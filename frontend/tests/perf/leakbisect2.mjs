import { chromium } from "@playwright/test";
const BASE = process.argv[2] ?? "http://127.0.0.1:8000";
const withPerf = process.argv[3] === "perf";
const variant = process.argv[4] ?? "none";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--js-flags=--expose-gc"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 960 } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");
if (variant === "heapprof") await cdp.send("HeapProfiler.enable");
if (variant === "console") page.on("console", (m) => { m.text(); });
if (variant === "network") await cdp.send("Network.enable");
if (variant === "init") await page.addInitScript(`window.__lt=[]; try{new PerformanceObserver((l)=>{for(const e of l.getEntries()) window.__lt.push([e.startTime,e.duration]);}).observe({type:"longtask",buffered:true});}catch(e){}`);
if (variant === "lcp") await page.addInitScript(`window.__v={}; try{new PerformanceObserver((l)=>{for(const e of l.getEntries()) window.__v.lcp=e.startTime;}).observe({type:"largest-contentful-paint",buffered:true});}catch(e){}`);
await page.goto(BASE + "/" + (withPerf ? "?perf=1" : ""));
await page.waitForTimeout(3000);
const read = async () => {
  await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(100); await cdp.send("HeapProfiler.collectGarbage");
  const d = await cdp.send("Memory.getDOMCounters");
  const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  return `nodes=${d.nodes} listeners=${d.jsEventListeners} heap=${(m.JSHeapUsedSize / 1048576).toFixed(1)}MB`;
};
console.log(withPerf ? "(?perf=1)" : "(no perf probe)", "cycle 0:", await read());
for (let c = 1; c <= 10; c++) {
  await page.locator('nav a[href="/yellow-river"]').click(); await page.waitForTimeout(1500);
  await page.locator('nav a[href="/"]').click(); await page.waitForTimeout(1500);
  if ([1, 2, 5, 10].includes(c)) console.log("cycle", c, ":", await read());
}
await b.close();

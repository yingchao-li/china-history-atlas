// Diagnostic: which route round-trips leak DOM nodes / listeners? (forced GC before every reading)
import { chromium } from "@playwright/test";
const BASE = process.argv[2] ?? "http://127.0.0.1:8000";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--js-flags=--expose-gc"] });
async function run(label, pathA, pathB, cycles = 6) {
  const ctx = await b.newContext({ viewport: { width: 1600, height: 960 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(BASE + pathA + "?perf=1");
  await page.waitForTimeout(2500);
  const read = async () => {
    await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(100); await cdp.send("HeapProfiler.collectGarbage");
    const d = await cdp.send("Memory.getDOMCounters");
    const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    return { nodes: d.nodes, listeners: d.jsEventListeners, heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1) };
  };
  await cdp.send("Performance.enable");
  const first = await read();
  for (let i = 0; i < cycles; i++) {
    await page.locator(`nav a[href="${pathB}"]`).click(); await page.waitForTimeout(1200);
    await page.locator(`nav a[href="${pathA}"]`).click(); await page.waitForTimeout(1200);
  }
  const last = await read();
  console.log(`${label.padEnd(34)} nodes ${first.nodes} → ${last.nodes} (${((last.nodes - first.nodes) / cycles).toFixed(0)}/cycle)  listeners ${first.listeners} → ${last.listeners} (${((last.listeners - first.listeners) / cycles).toFixed(0)}/cycle)  heap ${first.heapMB} → ${last.heapMB} MB`);
  await ctx.close();
}
await run("sources ↔ statistics (no map)", "/sources", "/statistics");
await run("sources ↔ compare (2 maps)", "/sources", "/compare");
await run("sources ↔ yellow-river (map+charts)", "/sources", "/yellow-river");
await run("sources ↔ atlas (map+panels)", "/sources", "/");
await run("atlas ↔ sources", "/", "/sources");
await b.close();

#!/usr/bin/env node
/**
 * Main-thread CPU profile (Chrome DevTools Profiler) of a scenario, summarised by script and by function.
 *   node tests/perf/cpuprofile.mjs --base http://127.0.0.1:8000 --scenario steps|pan|drag --out ../perf/results/cpuprofile_before_steps.json
 * Self time is attributed to the function on top of the stack; "(program)" / "(idle)" / "(garbage collector)" are Chrome internals.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => { if (x.startsWith("--")) acc.push([x.slice(2), all[i + 1]]); return acc; }, []));
const BASE = a.base ?? "http://127.0.0.1:8000";
const SCEN = a.scenario ?? "steps";
const OUT = a.out ?? `../perf/results/cpuprofile_${SCEN}.json`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: process.env.PW_CHROME || "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await page.goto(BASE + "/?perf=1");
await page.waitForFunction(() => window.__atlasPerf?.marks.some((m) => m.name === "map-idle"), null, { timeout: 60000 });
await page.evaluate(() => window.__atlasPerf.store.getState().setYear(600));
await sleep(2500);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
await cdp.send("Profiler.start");
const t0 = Date.now();
if (SCEN === "steps") {
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() => window.__atlasPerf.store.getState().step(1));
    await sleep(300);
  }
} else if (SCEN === "pan") {
  const box = await page.locator(".maplibregl-canvas").first().boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down();
  for (let i = 0; i < 120; i++) { await page.mouse.move(cx + Math.sin(i / 8) * 260, cy + Math.cos(i / 8) * 120); await sleep(16); }
  await page.mouse.up();
} else if (SCEN === "idle") {
  await sleep(5000);
}
const wall = Date.now() - t0;
const { profile } = await cdp.send("Profiler.stop");
await b.close();

const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
const byFn = new Map(), byScript = new Map();
let total = 0;
for (const [id, us] of self) {
  const n = nodes.get(id);
  const cf = n.callFrame;
  const url = cf.url ? cf.url.replace(/^https?:\/\/[^/]+/, "").replace(/\?.*$/, "") : cf.functionName.startsWith("(") ? cf.functionName : "(native)";
  const label = url.includes("maplibre-") ? "maplibre-gl bundle" : url.includes("echarts-") ? "echarts bundle" : /\/assets\/index-.*\.js/.test(url) ? "app + react bundle" : url;
  const fn = `${cf.functionName || "(anonymous)"} @ ${label}:${cf.lineNumber}`;
  byFn.set(fn, (byFn.get(fn) ?? 0) + us);
  byScript.set(label, (byScript.get(label) ?? 0) + us);
  total += us;
}
const top = (m, k) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, k).map(([name, us]) => ({ name, ms: +(us / 1000).toFixed(1), pct_of_profile: +((us / total) * 100).toFixed(1) }));
const res = { scenario: SCEN, wall_ms: wall, sampled_ms: +(total / 1000).toFixed(0), by_script: top(byScript, 8), top_functions: top(byFn, 22) };
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
fs.writeFileSync(path.resolve(OUT), JSON.stringify(res, null, 1));
console.log(`scenario=${SCEN} wall=${wall} ms, sampled main-thread time=${res.sampled_ms} ms`);
console.log("by script:"); for (const r of res.by_script) console.log(`  ${String(r.ms).padStart(8)} ms ${String(r.pct_of_profile).padStart(5)}%  ${r.name}`);
console.log("top self-time functions:"); for (const r of res.top_functions) console.log(`  ${String(r.ms).padStart(8)} ms ${String(r.pct_of_profile).padStart(5)}%  ${r.name}`);

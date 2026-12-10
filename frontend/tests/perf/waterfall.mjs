#!/usr/bin/env node
/** Cold-start network waterfall + DOM weight. node tests/perf/waterfall.mjs --base http://127.0.0.1:8000 --out ../perf/results/waterfall_before.json */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const a = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, all) => { if (x.startsWith("--")) acc.push([x.slice(2), all[i + 1]]); return acc; }, []));
const BASE = a.base ?? "http://127.0.0.1:8000";
const OUT = a.out ?? "../perf/results/waterfall.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: process.env.PW_CHROME || "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const out = {};
for (const year of [618, 2026]) {
  const ctx = await b.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((y) => { try { localStorage.setItem("china-history-atlas", JSON.stringify({ state: { year: y }, version: 1 })); } catch {} }, year);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  const reqs = new Map();
  let t0 = null;
  cdp.on("Network.requestWillBeSent", (e) => { t0 ??= e.timestamp; reqs.set(e.requestId, { url: e.request.url.replace(BASE, ""), type: e.type, start: (e.timestamp - t0) * 1000, bytes: 0 }); });
  cdp.on("Network.responseReceived", (e) => { const r = reqs.get(e.requestId); if (r) r.ttfb_end = (e.timestamp - t0) * 1000; });
  cdp.on("Network.loadingFinished", (e) => { const r = reqs.get(e.requestId); if (r) { r.end = (e.timestamp - t0) * 1000; r.bytes = e.encodedDataLength; } });
  await page.goto(BASE + "/?perf=1", { waitUntil: "commit" });
  await page.waitForFunction(() => window.__atlasPerf?.marks.some((m) => m.name === "map-idle"), null, { timeout: 60000 });
  await sleep(500);
  const dom = await page.evaluate(() => ({
    total_nodes: document.getElementsByTagName("*").length,
    timeline_svg_elements: document.querySelectorAll('[data-testid="timeline"] svg *').length,
    label_markers: document.querySelectorAll(".atlas-label").length,
    city_markers: document.querySelectorAll(".atlas-city").length,
    event_markers: document.querySelectorAll(".atlas-event").length,
    hidden_markers: [...document.querySelectorAll(".atlas-label,.atlas-city,.atlas-event")].filter((e) => e.style.display === "none").length,
    canvases: document.querySelectorAll("canvas").length,
    marks: window.__atlasPerf.marks.filter((m) => ["data-arrived", "data-pushed", "map-idle"].includes(m.name)).slice(0, 3).map((m) => [m.name, Math.round(m.t)]),
    vitals: window.__atlasPerf.mapInits,
  }));
  const rows = [...reqs.values()].filter((r) => r.end != null).sort((x, y) => x.start - y.start).map((r) => ({ url: r.url.length > 90 ? r.url.slice(0, 87) + "…" : r.url, type: r.type, start_ms: Math.round(r.start), end_ms: Math.round(r.end), kb: +(r.bytes / 1024).toFixed(1) }));
  out[`year_${year}`] = { dom, requests: rows };
  await ctx.close();
}
await b.close();
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
fs.writeFileSync(path.resolve(OUT), JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) {
  console.log(`\n== ${k}  DOM: ${JSON.stringify(v.dom)}`);
  for (const r of v.requests) console.log(`${String(r.start_ms).padStart(5)} → ${String(r.end_ms).padStart(5)} ms  ${String(r.kb).padStart(7)} KB  ${r.type.padEnd(8)} ${r.url}`);
}

#!/usr/bin/env node
/**
 * Front-end performance benchmark. Drives a *production* build in real Chrome and records what happens.
 *
 *   node tests/perf/bench.mjs --base http://127.0.0.1:8000 --label before --out ../perf/results/frontend_before.json
 *   node tests/perf/bench.mjs --base ... --only cold,steps         # subset of scenarios
 *   node tests/perf/bench.mjs --profile-base http://127.0.0.1:8001 # also collect React commit counts (profiling build)
 *
 * Requires the API + built frontend to be served from --base (e.g. uvicorn serves frontend/dist) and Chrome at
 * $PW_CHROME (default /usr/bin/google-chrome). The page is opened with ?perf=1, which turns on the probes in
 * src/lib/perf.ts (map instance counts, setData counts, year → idle marks).
 *
 * IMPORTANT: in a headless Linux sandbox WebGL is software-rendered (SwiftShader), so absolute frame rates and
 * "time to idle" are far worse than on a Mac GPU. Use the numbers to compare before/after on the same machine,
 * not as the speed of a user's computer. Network, request counts, setData counts, commits and heap are
 * hardware-independent.
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// ------------------------------------------------------------------ args
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "true"]);
    return acc;
  }, []),
);
const BASE = (args.base ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const PROFILE_BASE = args["profile-base"] ? args["profile-base"].replace(/\/$/, "") : null;
const LABEL = args.label ?? "run";
const OUT = args.out ?? `../perf/results/frontend_${LABEL}.json`;
const ONLY = args.only ? new Set(args.only.split(",")) : null;
const COLD_RUNS = Number(args["cold-runs"] ?? 5);
const CHROME = process.env.PW_CHROME || (fs.existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
const want = (k) => !ONLY || ONLY.has(k);

// ------------------------------------------------------------------ stats helpers
const pct = (xs, p) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const k = ((a.length - 1) * p) / 100;
  const lo = Math.floor(k);
  const hi = Math.min(lo + 1, a.length - 1);
  return +(a[lo] + (a[hi] - a[lo]) * (k - lo)).toFixed(1);
};
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
const summarise = (xs) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), max: xs.length ? +Math.max(...xs).toFixed(1) : null, mean: xs.length ? +(sum(xs) / xs.length).toFixed(1) : null });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mb = (b) => +(b / 1048576).toFixed(2);

// ------------------------------------------------------------------ browser plumbing
const INIT = `
  window.__lt = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
  window.__vitals = {};
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__vitals.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__vitals.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch (e) {}
  window.__frames = null;
  window.__startFrames = () => { window.__frames = []; let last = performance.now(); const tick = (t) => { if (window.__frames === null) return; window.__frames.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick); };
  window.__stopFrames = () => { const f = window.__frames; window.__frames = null; return f || []; };
`;

async function launch() {
  return chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-precise-memory-info", "--js-flags=--expose-gc",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
  });
}

/** One page with network accounting, console capture and a CDP session. */
async function openPage(browser, base, { url = "/?perf=1", fresh = true, ctx = null, wait = true } = {}) {
  const context = ctx ?? (await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 }));
  const page = await context.newPage();
  await page.addInitScript(INIT);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  const net = { reqs: new Map(), t0: Date.now() };
  cdp.on("Network.requestWillBeSent", (e) => net.reqs.set(e.requestId, { url: e.request.url, type: e.type, start: e.timestamp, bytes: 0, done: false, canceled: false, fromCache: false }));
  cdp.on("Network.requestServedFromCache", (e) => { const r = net.reqs.get(e.requestId); if (r) r.fromCache = true; });
  cdp.on("Network.loadingFinished", (e) => { const r = net.reqs.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; r.done = true; r.end = e.timestamp; } });
  cdp.on("Network.loadingFailed", (e) => { const r = net.reqs.get(e.requestId); if (r) { r.canceled = !!e.canceled; r.done = true; r.failed = true; r.end = e.timestamp; } });
  const logs = { errors: [], warnings: [] };
  page.on("console", (m) => {
    if (m.type() === "error") logs.errors.push(m.text().slice(0, 240));
    else if (m.type() === "warning") logs.warnings.push(m.text().slice(0, 240));
  });
  page.on("pageerror", (e) => logs.errors.push("pageerror: " + String(e).slice(0, 240)));
  if (wait) await page.goto(base + url, { waitUntil: "commit" });
  return { page, cdp, net, logs, context };
}

const netSummary = (net, since = 0) => {
  const rs = [...net.reqs.values()].filter((r) => r.start >= since);
  const api = rs.filter((r) => r.url.includes("/api/"));
  const kind = (r) => (r.url.includes("/api/") ? "api" : /\.js(\?|$)/.test(r.url) ? "js" : /\.css(\?|$)/.test(r.url) ? "css" : "other");
  const bytes = { api: 0, js: 0, css: 0, other: 0 };
  for (const r of rs) bytes[kind(r)] += r.bytes || 0;
  return {
    requests: rs.length,
    api_requests: api.length,
    api_canceled: api.filter((r) => r.canceled).length,
    api_map_requests: api.filter((r) => /\/api\/map\//.test(r.url)).length,
    api_map_canceled: api.filter((r) => /\/api\/map\//.test(r.url) && r.canceled).length,
    transferred_kb: Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, Math.round(v / 1024)])),
    transferred_total_kb: Math.round(sum(Object.values(bytes)) / 1024),
  };
};

const metrics = async (cdp) => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
async function heap(cdp, page) {
  await cdp.send("HeapProfiler.enable").catch(() => {});
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  await sleep(150);
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  const m = await metrics(cdp);
  const dom = await cdp.send("Memory.getDOMCounters").catch(() => ({}));
  const canvases = await page.evaluate(() => document.querySelectorAll("canvas").length).catch(() => null);
  return { js_heap_mb: mb(m.JSHeapUsedSize), nodes: dom.nodes ?? m.Nodes, js_listeners: dom.jsEventListeners ?? m.JSEventListeners, documents: dom.documents, canvases };
}

const waitMapReady = (page, timeout = 60000) =>
  page.waitForFunction(() => window.__atlasPerf?.marks.some((m) => m.name === "map-idle"), null, { timeout });

const perfReset = (page) => page.evaluate(() => { const p = window.__atlasPerf; p.marks.length = 0; p.setData = {}; p.setDataFeatures = 0; p.lt0 = window.__lt.length; });
const perfRead = (page) => page.evaluate(() => {
  const p = window.__atlasPerf;
  return { marks: p.marks.map((m) => ({ n: m.name, t: m.t, d: m.detail })), setData: p.setData, mapInits: p.mapInits, mapRemoves: p.mapRemoves, renders: p.renders, lt: window.__lt.slice(p.lt0 ?? 0) };
});

const setYear = (page, y) => page.evaluate((y) => window.__atlasPerf.store.getState().setYear(y), y);
const longTasks = (lt) => ({ count: lt.length, total_ms: +sum(lt.map((x) => x[1])).toFixed(0), max_ms: lt.length ? +Math.max(...lt.map((x) => x[1])).toFixed(0) : 0 });
const sumValues = (o) => Object.values(o).reduce((s, v) => s + v, 0);

/** latency of each year change: year-set → map-idle (and the stages in between). */
function latencies(marks) {
  const out = [];
  for (const m of marks.filter((x) => x.n === "year-set")) {
    const arrived = marks.find((x) => x.n === "data-arrived" && x.d === m.d && x.t >= m.t);
    const idle = marks.find((x) => x.n === "map-idle" && x.d === m.d && x.t >= m.t);
    out.push({ year: m.d, to_data: arrived ? arrived.t - m.t : null, to_idle: idle ? idle.t - m.t : null });
  }
  return out;
}

// ------------------------------------------------------------------ snapshot ids (to label same/different-snapshot steps)
const snapCache = new Map();
async function snapshotOf(y) {
  if (snapCache.has(y)) return snapCache.get(y);
  const r = await fetch(`${BASE}/api/territories/${y}?source=auto&zoom=5`);
  const j = await r.json();
  const id = j.resolution?.snapshot_id ?? `none:${y}`;
  snapCache.set(y, id);
  return id;
}

// ------------------------------------------------------------------ scenarios
const results = { label: LABEL, base: BASE, chrome: CHROME, when: new Date().toISOString(), note: "headless Chrome, SwiftShader software WebGL, 1600x960 @1x", scenarios: {} };
const errorsAll = [];

async function scenarioCold(browser) {
  const runs = { cold: [], warm: [] };
  for (const mode of ["cold", "warm"]) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
    for (let i = 0; i < COLD_RUNS; i++) {
      // cold: brand-new context each time (empty HTTP cache). warm: same context, cache populated by a priming load
      let ctx = context;
      if (mode === "cold") ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
      if (mode === "warm" && i === 0) {
        const prime = await openPage(browser, BASE, { ctx });
        await waitMapReady(prime.page);
        await prime.page.close();
      }
      const h = await openPage(browser, BASE, { ctx });
      await waitMapReady(h.page);
      await sleep(400);
      const p = await perfRead(h.page);
      const v = await h.page.evaluate(() => ({ ...window.__vitals, idle: window.__atlasPerf.marks.find((m) => m.name === "map-idle")?.t, arrived: window.__atlasPerf.marks.find((m) => m.name === "data-arrived")?.t, dcl: performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd, load: performance.getEntriesByType("navigation")[0]?.loadEventEnd }));
      const m = await metrics(h.cdp);
      const hp = await heap(h.cdp, h.page);
      runs[mode].push({
        fcp: v.fcp, lcp: v.lcp, dcl: v.dcl, load: v.load, first_data: v.arrived, first_map_idle: v.idle,
        script_ms: +(m.ScriptDuration * 1000).toFixed(0), layout_ms: +(m.LayoutDuration * 1000).toFixed(0), style_ms: +(m.RecalcStyleDuration * 1000).toFixed(0),
        long_tasks: longTasks(p.lt), ...netSummary(h.net), ...hp, map_inits: p.mapInits,
        console_errors: h.logs.errors.length,
      });
      errorsAll.push(...h.logs.errors.map((e) => `[cold:${mode}] ${e}`));
      await h.page.close();
      if (mode === "cold") await ctx.close();
    }
    await context.close();
  }
  const agg = (rs, k) => summarise(rs.map((r) => r[k]).filter((x) => x != null));
  const view = (rs) => Object.fromEntries(["fcp", "lcp", "load", "first_data", "first_map_idle", "script_ms", "transferred_total_kb", "requests", "api_requests", "js_heap_mb", "map_inits"].map((k) => [k, agg(rs, k)]));
  results.scenarios.cold_start = { runs: COLD_RUNS, cold: view(runs.cold), warm_cache: view(runs.warm), cold_transferred_kb_breakdown: runs.cold[0]?.transferred_kb, raw: runs };
}

async function scenarioSteps(browser) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await sleep(800);
  // (a) sequential +1 steps, waiting for the map to go idle each time (like clicking "next year" slowly)
  const seq = [];
  await setYear(h.page, 600);
  await sleep(1500);
  await perfReset(h.page);
  const t0 = h.net.t0;
  const start = [...h.net.reqs.values()].length;
  for (let i = 0; i < 60; i++) {
    const y = 600 + i + 1;
    await h.page.evaluate(() => window.__atlasPerf.store.getState().step(1));
    await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), y, { timeout: 15000 }).catch(() => {});
    await sleep(120);
  }
  const pSeq = await perfRead(h.page);
  const lat = latencies(pSeq.marks);
  const snap600 = await snapshotOf(600);
  for (const l of lat) l.snapshot = await snapshotOf(l.year);
  lat.forEach((l, i) => { l.same_snapshot = l.snapshot === (i === 0 ? snap600 : lat[i - 1].snapshot); });
  const seqNet = [...h.net.reqs.values()].slice(start);
  results.scenarios.step_sequential = {
    steps: 60,
    to_idle_ms: summarise(lat.map((l) => l.to_idle).filter((x) => x != null)),
    to_data_ms: summarise(lat.map((l) => l.to_data).filter((x) => x != null)),
    same_snapshot_steps: lat.filter((l) => l.same_snapshot).length,
    to_idle_same_snapshot_ms: summarise(lat.filter((l) => l.same_snapshot).map((l) => l.to_idle).filter((x) => x != null)),
    to_idle_changed_snapshot_ms: summarise(lat.filter((l) => !l.same_snapshot).map((l) => l.to_idle).filter((x) => x != null)),
    api_map_requests: seqNet.filter((r) => /\/api\/map\//.test(r.url)).length,
    api_map_requests_per_step: +(seqNet.filter((r) => /\/api\/map\//.test(r.url)).length / 60).toFixed(2),
    setData_calls: sumValues(pSeq.setData),
    setData_calls_per_step: +(sumValues(pSeq.setData) / 60).toFixed(1),
    setData_per_source_per_step: Object.fromEntries(Object.entries(pSeq.setData).map(([k, v]) => [k, +(v / 60).toFixed(2)])),
    long_tasks: longTasks(pSeq.lt),
    map_inits: pSeq.mapInits, map_removes: pSeq.mapRemoves,
  };

  // (b) random jumps to years that were never visited → cache misses (prefetch can't help)
  const jumps = [1111, -221, 1820, 280, 1279, -500, 960, 1500, 750, 1368, 420, 1700];
  await perfReset(h.page);
  const startJ = [...h.net.reqs.values()].length;
  for (const y of jumps) {
    await setYear(h.page, y);
    await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), y, { timeout: 15000 }).catch(() => {});
    await sleep(250);
  }
  const pJ = await perfRead(h.page);
  const latJ = latencies(pJ.marks);
  const jNet = [...h.net.reqs.values()].slice(startJ);
  results.scenarios.step_random_jump = {
    jumps: jumps.length,
    to_idle_ms: summarise(latJ.map((l) => l.to_idle).filter((x) => x != null)),
    to_data_ms: summarise(latJ.map((l) => l.to_data).filter((x) => x != null)),
    api_map_requests: jNet.filter((r) => /\/api\/map\//.test(r.url)).length,
    per_year: latJ,
    long_tasks: longTasks(pJ.lt),
  };

  // (c) revisit: jump back to years already seen (client cache hits)
  await perfReset(h.page);
  const startR = [...h.net.reqs.values()].length;
  for (const y of jumps.slice(0, 8)) {
    await setYear(h.page, y);
    await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), y, { timeout: 15000 }).catch(() => {});
    await sleep(250);
  }
  const pR = await perfRead(h.page);
  const latR = latencies(pR.marks);
  results.scenarios.step_revisit_cached = {
    jumps: 8,
    to_idle_ms: summarise(latR.map((l) => l.to_idle).filter((x) => x != null)),
    api_map_requests: [...h.net.reqs.values()].slice(startR).filter((r) => /\/api\/map\//.test(r.url)).length,
    setData_calls_per_jump: +(sumValues(pR.setData) / 8).toFixed(1),
  };
  errorsAll.push(...h.logs.errors.map((e) => `[steps] ${e}`));
  await h.page.close();
}

async function scenarioSameSnapshot(browser) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await setYear(h.page, 618);
  await sleep(2500);
  const ids = [618, 619, 620, 621].map(snapshotOf);
  const snaps = await Promise.all(ids);
  await perfReset(h.page);
  const before = [...h.net.reqs.values()].length;
  for (const y of [619, 620, 621]) {
    await setYear(h.page, y);
    await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), y, { timeout: 15000 }).catch(() => {});
    await sleep(300);
  }
  const p = await perfRead(h.page);
  const reqs = [...h.net.reqs.values()].slice(before).filter((r) => /\/api\//.test(r.url));
  results.scenarios.same_snapshot = {
    years: [618, 619, 620, 621], snapshot_ids: snaps,
    api_requests_for_3_steps: reqs.length,
    api_requests_urls: reqs.map((r) => r.url.replace(BASE, "")),
    setData_calls_for_3_steps: sumValues(p.setData),
    setData_by_source: p.setData,
    ideal: "0 requests and 0 setData calls when the snapshot did not change",
  };
  await h.page.close();
}

async function scenarioHoldKey(browser) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await setYear(h.page, 300);
  await sleep(2500);
  await h.page.getByTestId("current-year").click();
  await perfReset(h.page);
  const before = [...h.net.reqs.values()].length;
  const m0 = await metrics(h.cdp);
  const t0 = Date.now();
  // key auto-repeat is ~30 Hz; hold for 4 s → 120 steps
  for (let i = 0; i < 120; i++) {
    await h.page.keyboard.press("ArrowRight");
    await sleep(33);
  }
  const heldMs = Date.now() - t0;
  const tSettle = Date.now();
  const expected = await h.page.evaluate(() => window.__atlasPerf.store.getState().year);
  await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), expected, { timeout: 60000 }).catch(() => {});
  const settleMs = Date.now() - tSettle;
  await sleep(500);
  const p = await perfRead(h.page);
  const m1 = await metrics(h.cdp);
  const reqs = [...h.net.reqs.values()].slice(before).filter((r) => /\/api\/map\//.test(r.url));
  const pushed = p.marks.filter((m) => m.n === "data-pushed").length;
  // stale check: the last map data pushed must be for the final year
  const lastPushed = [...p.marks].reverse().find((m) => m.n === "data-pushed")?.d;
  results.scenarios.hold_arrow_key = {
    steps: 120, held_ms: heldMs, final_year: expected, last_year_rendered: lastPushed, stale_final_state: lastPushed !== expected,
    settle_after_release_ms: settleMs,
    map_requests_started: reqs.length, map_requests_canceled: reqs.filter((r) => r.canceled).length,
    map_requests_completed: reqs.filter((r) => !r.failed).length,
    map_mb_downloaded: mb(sum(reqs.map((r) => r.bytes || 0))),
    wasted_requests_for_years_not_viewed: reqs.filter((r) => { const y = Number(r.url.match(/\/api\/map\/(-?\d+)/)?.[1]); return y > expected || y < 300; }).length,
    data_pushed_to_map: pushed,
    setData_calls: sumValues(p.setData),
    long_tasks: longTasks(p.lt),
    main_thread_busy_s: +(m1.TaskDuration - m0.TaskDuration).toFixed(2),
    wall_s: +(heldMs / 1000).toFixed(2),
  };
  errorsAll.push(...h.logs.errors.map((e) => `[hold] ${e}`));
  await h.page.close();
}

async function dragOnce(browser, row) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await setYear(h.page, 618);
  await sleep(2500);
  const box = await h.page.locator('[data-testid="timeline"] svg').boundingBox();
  // "lane" = on the dynasty blocks (they have a click handler); "coverage" = on the data-coverage strips (no handler)
  const y0 = row === "lane" ? box.y + 24 : box.y + box.height - 8;
  const xa = box.x + 90;
  const xb = box.x + box.width - 30;
  await perfReset(h.page);
  const before = [...h.net.reqs.values()].length;
  const m0 = await metrics(h.cdp);
  await h.page.evaluate(() => window.__startFrames());
  await h.page.mouse.move(xa, y0);
  await h.page.mouse.down();
  const N = 80;
  const t0 = Date.now();
  for (let i = 1; i <= N; i++) {
    await h.page.mouse.move(xa + ((xb - xa) * i) / N, y0);
    await sleep(15);
  }
  const dragMs = Date.now() - t0;
  // the year the user sees under the pointer: the scrub preview while dragging, else the committed year
  const yearAtRelease = await h.page.evaluate(() => { const st = window.__atlasPerf.store.getState(); return st.scrubYear ?? st.year; });
  const reqsAtRelease = [...h.net.reqs.values()].slice(before).filter((r) => /\/api\/map\//.test(r.url) && !r.done).length;
  const tUp = Date.now();
  await h.page.mouse.up();
  await sleep(100);
  const finalYear = await h.page.evaluate(() => window.__atlasPerf.store.getState().year);
  await h.page.waitForFunction((y) => window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === y), finalYear, { timeout: 60000 }).catch(() => {});
  const settleMs = Date.now() - tUp;
  const frames = await h.page.evaluate(() => window.__stopFrames());
  await sleep(500);
  const p = await perfRead(h.page);
  const m1 = await metrics(h.cdp);
  const reqs = [...h.net.reqs.values()].slice(before).filter((r) => /\/api\/map\//.test(r.url));
  const lastPushed = [...p.marks].reverse().find((m) => m.n === "data-pushed")?.d;
  errorsAll.push(...h.logs.errors.map((e) => `[drag:${row}] ${e}`));
  await h.page.close();
  return {
    start_row: row, pointer_moves: N, drag_ms: dragMs, year_changes: p.marks.filter((m) => m.n === "year-set").length, preview_changes: p.marks.filter((m) => m.n === "scrub-set").length,
    year_at_release: yearAtRelease, year_after_release: finalYear, year_jumped_on_release: finalYear !== yearAtRelease,
    last_year_rendered: lastPushed, map_shows_final_year: lastPushed === finalYear,
    settle_after_release_ms: settleMs, map_requests_in_flight_at_release: reqsAtRelease,
    map_requests_started: reqs.length, map_requests_canceled: reqs.filter((r) => r.canceled).length, map_mb_downloaded: mb(sum(reqs.map((r) => r.bytes || 0))),
    data_pushed_to_map: p.marks.filter((m) => m.n === "data-pushed").length,
    setData_calls: sumValues(p.setData),
    frame_ms: summarise(frames), frames_over_50ms: frames.filter((f) => f > 50).length, frames_over_100ms: frames.filter((f) => f > 100).length, frames_total: frames.length,
    long_tasks: longTasks(p.lt),
    main_thread_busy_s: +(m1.TaskDuration - m0.TaskDuration).toFixed(2),
  };
}

async function scenarioTimelineDrag(browser) {
  results.scenarios.timeline_drag = await dragOnce(browser, "coverage");
  results.scenarios.timeline_drag_from_dynasty_block = await dragOnce(browser, "lane");
}

async function scenarioPlayback(browser) {
  const out = {};
  for (const speed of [1, 10]) {
    const h = await openPage(browser, BASE);
    await waitMapReady(h.page);
    await h.page.evaluate((speed) => { const s = window.__atlasPerf.store.getState(); s.setYear(200); s.setSpeed(speed); }, speed);
    await sleep(2500);
    const hp0 = await heap(h.cdp, h.page);
    await perfReset(h.page);
    const before = [...h.net.reqs.values()].length;
    const m0 = await metrics(h.cdp);
    await h.page.evaluate(() => { window.__startFrames(); window.__atlasPerf.store.getState().setPlaying(true); });
    const DUR = 15000;
    await sleep(DUR);
    await h.page.evaluate(() => window.__atlasPerf.store.getState().setPlaying(false));
    const frames = await h.page.evaluate(() => window.__stopFrames());
    await sleep(800);
    const p = await perfRead(h.page);
    const m1 = await metrics(h.cdp);
    const hp1 = await heap(h.cdp, h.page);
    const sets = p.marks.filter((m) => m.n === "year-set");
    const gaps = sets.slice(1).map((m, i) => m.t - sets[i].t);
    const reqs = [...h.net.reqs.values()].slice(before).filter((r) => /\/api\/map\//.test(r.url));
    const tick = await h.page.evaluate(() => window.__atlasPerf.store.getState().tickMs);
    out[`speed_${speed}`] = {
      target_tick_ms: tick, ticks_achieved: sets.length, ticks_expected: Math.floor(DUR / tick),
      tick_gap_ms: summarise(gaps), stalls_over_2x_target: gaps.filter((g) => g > tick * 2).length,
      years_advanced: sets.length ? Math.abs(sets.at(-1).d - sets[0].d) : 0,
      map_requests: reqs.length, map_requests_canceled: reqs.filter((r) => r.canceled).length, map_mb: mb(sum(reqs.map((r) => r.bytes || 0))),
      setData_calls: sumValues(p.setData),
      frame_ms: summarise(frames), frames_over_100ms: frames.filter((f) => f > 100).length,
      long_tasks: longTasks(p.lt),
      main_thread_busy_pct: +(((m1.TaskDuration - m0.TaskDuration) / (DUR / 1000)) * 100).toFixed(0),
      heap_before_mb: hp0.js_heap_mb, heap_after_mb: hp1.js_heap_mb, nodes_before: hp0.nodes, nodes_after: hp1.nodes, listeners_before: hp0.js_listeners, listeners_after: hp1.js_listeners,
    };
    errorsAll.push(...h.logs.errors.map((e) => `[play${speed}] ${e}`));
    await h.page.close();
  }
  results.scenarios.playback = out;
}

async function scenarioPanZoom(browser) {
  const out = {};
  for (const [name, year] of [["political_618", 618], ["modern_2026", 2026]]) {
    const h = await openPage(browser, BASE);
    await waitMapReady(h.page);
    await setYear(h.page, year);
    await sleep(3000);
    const box = await h.page.locator(".maplibregl-canvas").first().boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await h.page.evaluate(() => window.__startFrames());
    const m0 = await metrics(h.cdp);
    const t0 = Date.now();
    await h.page.mouse.move(cx, cy);
    await h.page.mouse.down();
    for (let i = 0; i < 90; i++) { await h.page.mouse.move(cx + Math.sin(i / 8) * 260, cy + Math.cos(i / 8) * 120); await sleep(16); }
    await h.page.mouse.up();
    for (let i = 0; i < 24; i++) { await h.page.mouse.wheel(0, i < 12 ? -120 : 120); await sleep(60); }
    await sleep(500);
    const frames = await h.page.evaluate(() => window.__stopFrames());
    const m1 = await metrics(h.cdp);
    const wall = (Date.now() - t0) / 1000;
    out[name] = {
      frames: frames.length, frame_ms: summarise(frames),
      avg_fps: +(frames.length / wall).toFixed(1), frames_over_50ms: frames.filter((f) => f > 50).length,
      main_thread_busy_pct: +(((m1.TaskDuration - m0.TaskDuration) / wall) * 100).toFixed(0),
      note: "software WebGL (SwiftShader): absolute FPS is not representative of a GPU",
    };
    errorsAll.push(...h.logs.errors.map((e) => `[pan:${name}] ${e}`));
    await h.page.close();
  }
  results.scenarios.pan_zoom = out;
}

async function scenarioRouteLeak(browser) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await sleep(1200);
  const samples = [];
  const take = async (cycle) => {
    const hp = await heap(h.cdp, h.page);
    const p = await perfRead(h.page);
    samples.push({ cycle, ...hp, map_inits: p.mapInits, map_removes: p.mapRemoves });
  };
  await take(0);
  for (let c = 1; c <= 10; c++) {
    await h.page.locator('nav a[href="/yellow-river"]').click();
    await sleep(1400);
    await h.page.locator('nav a[href="/"]').click();
    await h.page.waitForFunction(() => !!document.querySelector('[data-testid="atlas-map"]'), null, { timeout: 20000 }).catch(() => {});
    await sleep(1400);
    if (c === 5 || c === 10) await take(c);
  }
  const warnings = h.logs.warnings.filter((w) => /WebGL|context/i.test(w));
  results.scenarios.route_switch_leak = {
    cycles: 10, samples,
    heap_growth_mb_0_to_10: +(samples.at(-1).js_heap_mb - samples[0].js_heap_mb).toFixed(2),
    node_growth_0_to_10: samples.at(-1).nodes - samples[0].nodes,
    listener_growth_0_to_10: samples.at(-1).js_listeners - samples[0].js_listeners,
    webgl_warnings: warnings.slice(0, 5),
    note: "map_inits counts every maplibre Map constructed; the South China Sea inset is a second map instance on modern years",
  };
  errorsAll.push(...h.logs.errors.map((e) => `[route] ${e}`));
  await h.page.close();
}

async function scenarioLongPlayMemory(browser) {
  const h = await openPage(browser, BASE);
  await waitMapReady(h.page);
  await h.page.evaluate(() => { const s = window.__atlasPerf.store.getState(); s.setYear(-700); s.setSpeed(50); });
  await sleep(2500);
  const hp0 = await heap(h.cdp, h.page);
  await h.page.evaluate(() => window.__atlasPerf.store.getState().setPlaying(true));
  const samples = [];
  for (let i = 0; i < 6; i++) {
    await sleep(10000);
    const y = await h.page.evaluate(() => window.__atlasPerf.store.getState().year);
    const m = await metrics(h.cdp);
    samples.push({ t_s: (i + 1) * 10, year: y, heap_mb_unforced: mb(m.JSHeapUsedSize) });
  }
  await h.page.evaluate(() => window.__atlasPerf.store.getState().setPlaying(false));
  await sleep(800);
  const hp1 = await heap(h.cdp, h.page);
  const years = await h.page.evaluate(() => window.__atlasPerf.store.getState().year);
  results.scenarios.long_playback_memory = {
    speed: 50, seconds: 60, start_year: -700, end_year: years,
    heap_after_gc_before_mb: hp0.js_heap_mb, heap_after_gc_after_mb: hp1.js_heap_mb, growth_mb: +(hp1.js_heap_mb - hp0.js_heap_mb).toFixed(2),
    nodes_before: hp0.nodes, nodes_after: hp1.nodes, listeners_before: hp0.js_listeners, listeners_after: hp1.js_listeners,
    samples,
  };
  errorsAll.push(...h.logs.errors.map((e) => `[longplay] ${e}`));
  await h.page.close();
}

async function scenarioRenders(browser) {
  // React commit counts need the profiling build, served from --profile-base
  const h = await openPage(browser, PROFILE_BASE);
  await waitMapReady(h.page);
  await setYear(h.page, 600);
  await sleep(2000);
  await perfReset(h.page);
  await h.page.evaluate(() => { for (const k of Object.keys(window.__atlasPerf.renders)) delete window.__atlasPerf.renders[k]; });
  for (let i = 0; i < 30; i++) {
    await h.page.evaluate(() => window.__atlasPerf.store.getState().step(1));
    await sleep(250);
  }
  await sleep(800);
  const p = await perfRead(h.page);
  const per = Object.fromEntries(Object.entries(p.renders).map(([k, v]) => [k, { commits: v.commits, commits_per_year_step: +(v.commits / 30).toFixed(2), total_render_ms: +v.actualMs.toFixed(0), avg_ms_per_commit: +(v.actualMs / Math.max(1, v.commits)).toFixed(2), max_ms: +v.maxMs.toFixed(1) }]));
  results.scenarios.react_renders_30_year_steps = { note: "React profiling build; 30 consecutive +1 year steps (each causes ≥1 store update)", components: per };
  await h.page.close();
}

// ------------------------------------------------------------------ main
const browser = await launch();
const order = [
  ["cold", scenarioCold], ["steps", scenarioSteps], ["snap", scenarioSameSnapshot], ["hold", scenarioHoldKey],
  ["drag", scenarioTimelineDrag], ["play", scenarioPlayback], ["pan", scenarioPanZoom], ["route", scenarioRouteLeak], ["mem", scenarioLongPlayMemory],
];
if (PROFILE_BASE) order.push(["renders", scenarioRenders]);
for (const [key, fn] of order) {
  if (!want(key)) continue;
  const t = Date.now();
  process.stdout.write(`▶ ${key} … `);
  try {
    await fn(browser);
    console.log(`done in ${((Date.now() - t) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.log(`FAILED: ${String(e).slice(0, 300)}`);
    results.scenarios[`${key}_error`] = String(e).slice(0, 500);
  }
}
await browser.close();
results.console_errors = [...new Set(errorsAll)].slice(0, 30);
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
if (args.merge && fs.existsSync(path.resolve(OUT))) {
  const prev = JSON.parse(fs.readFileSync(path.resolve(OUT), "utf8"));
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.endsWith("_error")));
  results.scenarios = { ...drop(prev.scenarios), ...results.scenarios };
  results.console_errors = [...new Set([...(prev.console_errors ?? []), ...results.console_errors])];
  results.merged_runs = [...(prev.merged_runs ?? [prev.when]), results.when];
}
fs.writeFileSync(path.resolve(OUT), JSON.stringify(results, null, 1));
console.log(`\nwritten ${path.resolve(OUT)}`);


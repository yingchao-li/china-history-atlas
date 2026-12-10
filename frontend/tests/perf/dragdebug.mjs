// Diagnostic: why does the map not show the final year after a fast timeline drag?
import { chromium } from "@playwright/test";
const BASE = process.argv[2] ?? "http://127.0.0.1:8000";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 960 } });
const page = await ctx.newPage();
const inflight = new Map(); const done = [];
page.on("request", (r) => { if (r.url().includes("/api/map/")) inflight.set(r, Date.now()); });
page.on("requestfinished", (r) => { if (inflight.has(r)) { done.push(["ok", r.url().match(/map\/(-?\d+)/)[1]]); inflight.delete(r); } });
page.on("requestfailed", (r) => { if (inflight.has(r)) { done.push(["fail:" + r.failure()?.errorText, r.url().match(/map\/(-?\d+)/)[1]]); inflight.delete(r); } });
await page.goto(BASE + "/?perf=1");
await page.waitForFunction(() => window.__atlasPerf?.marks.some((m) => m.name === "map-idle"), null, { timeout: 60000 });
await page.waitForTimeout(2000);
const box = await page.locator('[data-testid="timeline"] svg').boundingBox();
const y0 = box.y + 24, xa = box.x + 90, xb = box.x + box.width - 30;
await page.evaluate(() => { window.__atlasPerf.marks.length = 0; });
await page.mouse.move(xa, y0); await page.mouse.down();
for (let i = 1; i <= 80; i++) { await page.mouse.move(xa + ((xb - xa) * i) / 80, y0); await page.waitForTimeout(15); }
const state = async (label) => {
  const s = await page.evaluate(() => {
    const st = window.__atlasPerf.store.getState();
    const m = window.__atlasPerf.marks;
    return { year: st.year, playing: st.playing, lastArrived: [...m].reverse().find((x) => x.name === "data-arrived")?.detail, lastPushed: [...m].reverse().find((x) => x.name === "data-pushed")?.detail, lastIdle: [...m].reverse().find((x) => x.name === "map-idle")?.detail, banner: document.querySelector('[data-testid="snapshot-banner"]')?.textContent?.slice(0, 80) };
  });
  console.log(label, JSON.stringify(s), "inflight:", [...inflight.keys()].map((r) => r.url().match(/map\/(-?\d+)/)[1]).join(","), "finished:", done.length);
};
await state("during-drag(end of moves)");
await page.mouse.up();
for (const wait of [1500, 3000, 6000, 12000]) { await page.waitForTimeout(wait); await state(`+${wait}ms after release`); }
await b.close();

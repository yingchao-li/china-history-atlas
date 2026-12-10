// Browser check for the foreign-influence layer: renders several years, clicks features, reports console problems.
import { chromium } from "@playwright/test";
const BASE = process.argv[2] ?? "http://127.0.0.1:8000";
const OUT = process.argv[3] ?? "/tmp/fi_shots";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 960 } });
const page = await ctx.newPage();
const problems = [];
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.slice(0, 200)}`));
page.on("requestfailed", (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
const fiRequests = [];
page.on("request", (r) => { if (r.url().includes("/api/foreign-influence")) fiRequests.push(r.url()); });

// 1) an older saved settings blob that does not know the new layers must still load
await page.addInitScript(() => {
  if (!localStorage.getItem("__seeded")) {
    localStorage.setItem("__seeded", "1");
    localStorage.setItem("china-history-atlas", JSON.stringify({
      version: 1,
      state: {
        year: 1860, speed: 1, source: "auto", mapMode: "political", modernView: "official", lang: "zh",
        layers: { territories: { visible: true, opacity: 1, width: 1, color: null, labels: "normal" } },
        layerOrder: ["territories", "cities", "events"],
      },
    }));
  }
});
await page.goto(BASE + "/?perf=1");
await page.waitForFunction(() => window.__atlasPerf?.marks.some((m) => m.name === "map-idle"), null, { timeout: 90000 });
const state0 = await page.evaluate(() => {
  const s = window.__atlasPerf.store.getState();
  return { year: s.year, order: s.layerOrder.length, spheres: s.layers.foreign_spheres, ports: s.layers.treaty_ports };
});
console.log("migrated state:", JSON.stringify(state0));

const setYear = async (y) => {
  await page.evaluate((yy) => window.__atlasPerf.store.getState().setYear(yy), y);
  await page.waitForFunction((yy) => window.__atlasPerf.store.getState().year === yy && window.__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === yy), y, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1200);
};
const mapFeatures = () => page.evaluate(() => {
  const m = window.__atlasPerf.map;
  const q = (id) => (m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none" ? m.querySourceFeatures(id.startsWith("fi-port") || id.startsWith("fi-terr") ? "foreign-points" : "foreign-spheres").length : -1);
  return {
    spheres: m.querySourceFeatures("foreign-spheres").length,
    points: m.querySourceFeatures("foreign-points").length,
    labels: [...document.querySelectorAll(".atlas-label--foreign")].filter((e) => e.style.display !== "none").length,
    portLabels: [...document.querySelectorAll(".atlas-label--port")].filter((e) => e.style.display !== "none").length,
    hatchVisible: q("fi-sphere-hatch"),
  };
});

for (const y of [1860, 1898, 1905, 1911, 1915, 1950]) {
  await setYear(y);
  const f = await mapFeatures();
  const legend = await page.locator('[data-testid="legend-foreign"]').count();
  const note = await page.locator('[data-testid="foreign-note"]').count();
  console.log(y, JSON.stringify(f), "legend:", legend, "note:", note);
  await page.locator('[data-testid="atlas-map"]').first().screenshot({ path: `${OUT}/y${y}.png` });
}

// 2) popups
await setYear(1905);
const click = async (lng, lat) => {
  const p = await page.evaluate(([x, y]) => { const pt = window.__atlasPerf.map.project([x, y]); return { x: pt.x, y: pt.y }; }, [lng, lat]);
  const box = await page.locator('[data-testid="atlas-map"]').first().boundingBox();
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await page.waitForTimeout(500);
};
await page.evaluate(() => window.__atlasPerf.map.jumpTo({ center: [118, 35], zoom: 5.2 }));
await page.waitForTimeout(1200);
await click(120.33, 36.09); // Kiaochow
console.log("popup kiaochow:", (await page.locator(".maplibregl-popup-content").first().innerText().catch(() => "NONE")).replace(/\n/g, " | ").slice(0, 420));
await page.locator('[data-testid="atlas-map"]').first().screenshot({ path: `${OUT}/popup_kiaochow.png` });
await click(117.0, 36.4); // inland Shandong: sphere
console.log("popup shandong:", (await page.locator(".maplibregl-popup-content").first().innerText().catch(() => "NONE")).replace(/\n/g, " | ").slice(0, 600));
await page.locator('[data-testid="atlas-map"]').first().screenshot({ path: `${OUT}/popup_sphere.png` });

// 3) ports on
await page.locator(".maplibregl-popup-close-button").first().click().catch(() => {});
await page.evaluate(() => window.__atlasPerf.store.getState().setLayer("treaty_ports", { visible: true }));
await page.evaluate(() => window.__atlasPerf.map.jumpTo({ center: [114, 31], zoom: 4.6 }));
await page.waitForTimeout(1500);
await click(121.435, 31.218); // Shanghai
console.log("popup shanghai:", (await page.locator(".maplibregl-popup-content").first().innerText().catch(() => "NONE")).replace(/\n/g, " | ").slice(0, 420));
await page.locator('[data-testid="atlas-map"]').first().screenshot({ path: `${OUT}/ports_shanghai.png` });

// 4) switching the layers off removes everything and does not refetch
await page.evaluate(() => { const s = window.__atlasPerf.store.getState(); for (const id of ["foreign_spheres", "foreign_territories", "treaty_ports"]) s.setLayer(id, { visible: false }); });
await page.waitForTimeout(800);
console.log("all off:", JSON.stringify(await mapFeatures()), "legend:", await page.locator('[data-testid="legend-foreign"]').count());

// 5) other layers still work: territories still drawn, polity click selects
const terr = await page.evaluate(() => window.__atlasPerf.map.querySourceFeatures("territories").length);
console.log("territory features:", terr);
console.log("foreign-influence requests:", fiRequests.length);
console.log("PROBLEMS:", problems.length ? "\n" + [...new Set(problems)].join("\n") : "none");
await b.close();

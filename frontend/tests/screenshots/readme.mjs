// Regenerates the README gallery (docs/screenshots/*.webp).
//   npm run screenshots:readme                       (API + built frontend on :8000)
//   ATLAS_SCREENSHOT_BASE=http://127.0.0.1:8765 PW_CHROME=/path/to/chrome npm run screenshots:readme
//   ATLAS_SCREENSHOT_ONLY=atlas-tang-669,compare-swipe-1280 npm run screenshots:readme   (subset)
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(here, "../../../docs/screenshots");
const baseURL = process.env.ATLAS_SCREENSHOT_BASE ?? "http://127.0.0.1:8000";
const only = process.env.ATLAS_SCREENSHOT_ONLY ? new Set(process.env.ATLAS_SCREENSHOT_ONLY.split(",")) : null;
const edge = "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
const executablePath = process.env.PW_CHROME ?? (existsSync(edge) ? edge : chromium.executablePath());

mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 1600, height: 960 },
  deviceScaleFactor: 1,
  locale: "zh-CN",
  colorScheme: "light",
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);

async function settle({ maps = 1, charts = 0, extra = 900 } = {}) {
  if (maps) await page.locator(".maplibregl-canvas:visible").nth(maps - 1).waitFor({ state: "visible" });
  if (charts) await page.locator("canvas:visible, svg:visible").nth(charts - 1).waitFor({ state: "visible" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(extra);
}

function toWebp(png, webp) {
  const cwebp = spawnSync("cwebp", ["-quiet", "-q", "84", png, "-o", webp]);
  if (cwebp.status === 0) return;
  // no cwebp (e.g. plain Linux): fall back to Pillow
  const py = spawnSync("python3", ["-I", "-c", "import sys;from PIL import Image;Image.open(sys.argv[1]).save(sys.argv[2],'WEBP',quality=84,method=6)", png, webp]);
  if (py.status !== 0) throw new Error(`webp conversion failed: ${cwebp.stderr ?? ""} ${py.stderr?.toString() ?? ""}`);
}

async function screenshot(name) {
  const png = path.join(outputDir, `${name}.png`);
  const webp = path.join(outputDir, `${name}.webp`);
  await page.screenshot({ path: png, fullPage: false });
  toWebp(png, webp);
  unlinkSync(png);
  console.log(`captured docs/screenshots/${name}.webp`);
}

/** Runs one scene; with ATLAS_SCREENSHOT_ONLY set, scenes not listed are skipped (their setup is cheap). */
async function scene(name, fn, after) {
  if (only && !only.has(name)) return;
  await fn();
  await screenshot(name);
  await after?.();
}

async function goto(route) {
  await page.goto(`${baseURL}${route}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("current-year").waitFor({ state: "visible" });
}

async function setYear(year) {
  // the Atlas page stays mounted (hidden) on other routes, so pick the visible year field
  const input = page.locator('[data-testid="year-input"]:visible');
  await input.fill(String(year));
  await input.press("Enter");
  await input.evaluate((el) => el.blur()); // no focus ring in the pictures
}

async function mode(m) {
  await page.getByTestId("map-mode").selectOption(m);
}

async function tab(name) {
  await page.getByTestId("left-panel").getByRole("tab", { name, exact: true }).click();
}

async function openPolity(name) {
  await tab("政权");
  // clicking the selected polity again would deselect it
  const selected = await page.evaluate(() => window.__atlasPerf?.store.getState().selectedPolity ?? null);
  if (selected !== name) await page.getByTestId("polity-list").getByText(name, { exact: true }).click();
  await page.getByTestId("polity-detail").waitFor({ state: "visible" });
}

async function closePolity() {
  const close = page.getByTestId("right-panel").getByRole("button", { name: "关闭" });
  if (await close.isVisible()) await close.click();
}

/** Camera moves need the opt-in probe (`?perf=1` exposes the main map as window.__atlasPerf.map). */
async function camera(center, zoom) {
  await page.evaluate(([c, z]) => window.__atlasPerf.map.jumpTo({ center: c, zoom: z }), [center, zoom]);
}

/** Open or fold the two sidebars (toolbar buttons), then wait for the width transition. */
async function sidebars(leftOpen, rightOpen) {
  const st = await page.evaluate(() => window.__atlasPerf.store.getState());
  if (st.leftOpen !== leftOpen) await page.getByRole("button", { name: "切换左侧栏" }).click();
  if (st.rightOpen !== rightOpen) await page.getByRole("button", { name: "切换详情栏" }).click();
  await page.waitForTimeout(450);
}

try {
  // ───────────── historical atlas
  await goto("/?perf=1");

  await scene("atlas-tang-669", async () => {
    await mode("political");
    await setYear("669");
    await openPolity("唐");
    await tab("朝代");
    await settle();
  });

  await scene("atlas-tang-669-direct", async () => {
    await mode("direct");
    await setYear("669");
    await openPolity("唐");
    await settle();
  });

  await scene("atlas-qin-221-bce", async () => {
    await setYear("前221");
    await openPolity("秦");
    await mode("physical");
    await settle();
  });

  await scene("atlas-song-1111", async () => {
    await mode("political");
    await setYear("1111");
    await openPolity("宋");
    await settle();
  });

  await scene("atlas-southern-song-1127-fullmap", async () => {
    await mode("political");
    await setYear("1127");
    await openPolity("南宋");
    await sidebars(false, false);
    await camera([114.5, 31.5], 4.7);
    await settle({ extra: 1500 });
  }, () => sidebars(true, true));

  await scene("atlas-uncertainty-1127", async () => {
    await closePolity();
    await setYear("1127");
    await mode("uncertainty");
    await camera([105, 35], 3.2);
    await tab("数据源");
    await settle();
  });

  await scene("atlas-population-1393", async () => {
    // regional registered density (Ming registers of 1393) with the record of one division
    await closePolity();
    await setYear("1393");
    await mode("population");
    await page.getByTestId("population-legend").waitFor({ state: "visible" });
    await camera([112, 31], 3.9);
    await settle({ extra: 1300 });
    const pos = await page.evaluate(() => window.__atlasPerf.map.project([120.2, 29.6]));
    const box = await page.getByTestId("atlas-map").first().boundingBox();
    await page.mouse.click(box.x + pos.x, box.y + pos.y);
    await page.locator('[data-testid="region-popup"]').waitFor({ state: "visible" });
    await page.waitForTimeout(300);
  }, () => page.locator(".maplibregl-popup-close-button").click());

  await scene("atlas-admin-layers-1410", async () => {
    await closePolity();
    await setYear("1410");
    await mode("admin");
    await tab("图层");
    await page.getByTestId("layer-manager").waitFor({ state: "visible" });
    await settle();
  });

  await scene("atlas-events-1855", async () => {
    await mode("political");
    await setYear("1855");
    await tab("事件");
    await page.getByTestId("event-list").waitFor({ state: "visible" });
    await camera([115.5, 35.5], 5.2);
    await settle({ extra: 1300 });
  });

  await scene("atlas-foreign-spheres-1900", async () => {
    await setYear("1900");
    await camera([112, 33], 3.6);
    await page.getByTestId("foreign-note").waitFor({ state: "visible" });
    await tab("朝代");
    await settle({ extra: 1300 });
  });

  await scene("atlas-treaty-popup-1914", async () => {
    await setYear("1914");
    await page.getByTestId("foreign-note").waitFor({ state: "visible" });
    await camera([120.33, 36.09], 6);
    await settle({ extra: 1300 });
    const pos = await page.evaluate(() => window.__atlasPerf.map.project([120.33, 36.09]));
    const box = await page.getByTestId("atlas-map").first().boundingBox();
    await page.mouse.click(box.x + pos.x, box.y + pos.y);
    await page.locator(".maplibregl-popup-content").waitFor({ state: "visible" });
    await page.waitForTimeout(400);
  }, () => page.locator(".maplibregl-popup-close-button").click());

  await scene("atlas-hb-labels-1280", async () => {
    // historical-basemaps marks no main polity: the largest polities still keep their names at low zoom
    await tab("数据源");
    await page.getByTestId("source-picker").getByRole("radio", { name: /^historical-basemaps/ }).check();
    await setYear("1280");
    await camera([88, 42], 2.5);
    await page.getByTestId("resolution-box").waitFor({ state: "visible" });
    await settle({ extra: 1500 });
  }, () => page.getByTestId("source-picker").getByRole("radio", { name: /^自动/ }).check());

  await scene("atlas-modern-2026", async () => {
    await setYear("2026");
    await mode("modern_official");
    await page.getByTestId("modern-info").waitFor({ state: "visible" });
    await camera([105, 34], 3.2);
    await settle({ maps: 2 });
  });

  await scene("atlas-timeline-scrub", async () => {
    await mode("political");
    await setYear("1350");
    await tab("朝代");
    await settle();
    const svg = page.getByTestId("timeline").locator("svg");
    const b = await svg.boundingBox();
    const y = b.y + 26; // inside the dynasty lane
    const x0 = b.x + b.width * 0.68;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x0 - i * 14, y);
    await page.getByTestId("scrub-chip").waitFor({ state: "visible" });
    await page.waitForTimeout(1300); // the map follows the preview year while dragging
  }, () => page.mouse.up());

  await scene("atlas-search", async () => {
    await setYear("756");
    await settle();
    const search = page.getByRole("textbox", { name: /搜索/ });
    await search.click();
    await search.fill("长安");
    await page.getByRole("button", { name: /长安/ }).first().waitFor({ state: "visible" });
    await page.waitForTimeout(500);
  }, async () => {
    await page.getByRole("textbox", { name: /搜索/ }).fill("");
    await page.getByTestId("current-year").click();
  });

  await scene("atlas-english-1700", async () => {
    await page.getByRole("button", { name: "中英文切换" }).click();
    await setYear("1700");
    await camera([105, 36], 3.2);
    await settle({ extra: 1300 });
  }, () => page.getByRole("button", { name: "中英文切换" }).click());

  // ───────────── Yellow River
  await goto("/yellow-river");
  await scene("yellow-river-1855", async () => {
    await setYear("1855");
    await settle({ maps: 1, charts: 1 });
  });
  await scene("yellow-river-1937-1939", async () => {
    await page.getByRole("button", { name: "1937/1939" }).click();
    await page.getByTestId("yr-compare-metrics").waitFor({ state: "visible" });
    await settle({ maps: 2, charts: 1 });
  });

  // ───────────── multi-source comparison
  await goto("/");
  await setYear("1280");
  await goto("/compare");
  await scene("compare-yuan-side-by-side", async () => {
    await page.getByTestId("compare-metrics").waitFor({ state: "visible" });
    await settle({ maps: 2 });
  });
  await scene("compare-yuan-swipe", async () => {
    await page.getByRole("button", { name: "卷帘", exact: true }).click();
    await page.getByRole("slider", { name: "卷帘位置" }).evaluate((el) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "42");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle({ maps: 2 });
  });
  await scene("compare-yuan-overlay", async () => {
    await page.getByRole("button", { name: "叠加", exact: true }).click();
    await settle({ maps: 1 });
  });

  // ───────────── population
  await goto("/population");
  await scene("population-density", async () => {
    await page.getByTestId("density-census_2020").waitFor({ state: "visible" });
    await page.evaluate(() => document.querySelector('[data-testid="density-multiples"]').scrollIntoView({ block: "start" }));
    await settle({ maps: 0, extra: 600 });
  });
  await scene("population-change", async () => {
    await page.evaluate(() => document.querySelector('[data-testid="density-change"]').scrollIntoView({ block: "start" }));
    const zj = page.getByTestId("density-change").locator('path[data-region="浙江"]').first();
    await zj.hover();
    await page.getByRole("tooltip").waitFor({ state: "visible" });
    await settle({ maps: 0, extra: 300 });
  });

  // ───────────── statistics, sources, export
  await goto("/");
  await setYear("1111");
  await mode("political");
  await page.getByRole("link", { name: "统计" }).click();
  await scene("statistics-overview", async () => {
    await page.getByTestId("statistics-page").waitFor({ state: "visible" });
    await settle({ maps: 0 });
  });
  await page.getByRole("link", { name: "数据" }).click();
  await scene("data-sources", async () => {
    await page.getByTestId("sources-page").waitFor({ state: "visible" });
    await settle({ maps: 0 });
  });

  await goto("/");
  await scene("export-dialog", async () => {
    await setYear("669");
    await mode("political");
    await page.getByTestId("export-button").click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
    await settle({ maps: 1 });
  });
} finally {
  await browser.close();
}

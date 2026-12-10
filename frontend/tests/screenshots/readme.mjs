import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(here, "../../../docs/screenshots");
const baseURL = process.env.ATLAS_SCREENSHOT_BASE ?? "http://127.0.0.1:8000";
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
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);

async function settle({ maps = 1, charts = 0 } = {}) {
  if (maps) await page.locator(".maplibregl-canvas").nth(maps - 1).waitFor({ state: "visible" });
  if (charts) await page.locator("canvas").nth(charts - 1).waitFor({ state: "visible" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(900);
}

async function screenshot(name) {
  const png = path.join(outputDir, `${name}.png`);
  const webp = path.join(outputDir, `${name}.webp`);
  await page.screenshot({ path: png, fullPage: false });
  const converted = spawnSync("cwebp", ["-quiet", "-q", "88", png, "-o", webp]);
  if (converted.status !== 0) {
    throw new Error(`cwebp failed for ${name}: ${converted.stderr?.toString() ?? "unknown error"}`);
  }
  unlinkSync(png);
  console.log(`captured docs/screenshots/${name}.webp`);
}

async function goto(route) {
  await page.goto(`${baseURL}${route}`, { waitUntil: "domcontentloaded" });
}

async function setYear(year) {
  const input = page.getByTestId("year-input");
  await input.fill(String(year));
  await input.press("Enter");
}

async function openPolity(name) {
  await page.getByRole("tab", { name: "政权" }).click();
  await page.getByTestId("polity-list").getByText(name, { exact: true }).click();
  await page.getByTestId("polity-detail").waitFor({ state: "visible" });
}

try {
  await goto("/");
  await setYear("669");
  await openPolity("唐");
  await settle();
  await screenshot("atlas-tang-669");

  await setYear("前221");
  await openPolity("秦");
  await page.getByTestId("map-mode").selectOption("physical");
  await settle();
  await screenshot("atlas-qin-221-bce");

  await setYear("1111");
  await page.getByTestId("map-mode").selectOption("political");
  await openPolity("宋");
  await settle();
  await screenshot("atlas-song-1111");

  await page.getByTestId("right-panel").getByRole("button", { name: "关闭" }).click();
  await setYear("1410");
  await page.getByTestId("map-mode").selectOption("admin");
  await page.getByRole("tab", { name: "图层" }).click();
  await page.getByTestId("layer-manager").waitFor({ state: "visible" });
  await settle();
  await screenshot("atlas-admin-layers-1410");

  await setYear("2026");
  await page.getByTestId("map-mode").selectOption("modern_official");
  await page.getByTestId("modern-info").waitFor({ state: "visible" });
  await settle({ maps: 2 });
  await screenshot("atlas-modern-2026");

  await goto("/yellow-river");
  await setYear("1855");
  await settle({ maps: 1, charts: 1 });
  await screenshot("yellow-river-1855");

  await page.getByRole("button", { name: "1937/1939" }).click();
  await page.getByTestId("yr-compare-metrics").waitFor({ state: "visible" });
  await settle({ maps: 2, charts: 1 });
  await screenshot("yellow-river-1937-1939");

  await goto("/");
  await setYear("1280");
  await goto("/compare");
  await page.getByTestId("compare-metrics").waitFor({ state: "visible" });
  await settle({ maps: 2 });
  await screenshot("compare-yuan-side-by-side");

  await page.getByRole("button", { name: "叠加", exact: true }).click();
  await settle({ maps: 1 });
  await screenshot("compare-yuan-overlay");

  await goto("/");
  await setYear("1111");
  await page.getByTestId("map-mode").selectOption("political");
  await page.getByRole("link", { name: "统计" }).click();
  await page.getByTestId("statistics-page").waitFor({ state: "visible" });
  await settle({ maps: 0 });
  await screenshot("statistics-overview");

  await page.getByRole("link", { name: "数据" }).click();
  await page.getByTestId("sources-page").waitFor({ state: "visible" });
  await settle({ maps: 0 });
  await screenshot("data-sources");

  await goto("/");
  await setYear("669");
  await page.getByTestId("map-mode").selectOption("political");
  await page.getByTestId("export-button").click();
  await page.getByRole("dialog").waitFor({ state: "visible" });
  await settle({ maps: 1 });
  await screenshot("export-dialog");
} finally {
  await browser.close();
}

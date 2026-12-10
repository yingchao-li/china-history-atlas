import { expect, test, type Page } from "@playwright/test";

async function goYear(page: Page, y: string) {
  await page.getByTestId("year-input").fill(y);
  await page.getByTestId("year-input").press("Enter");
}

test("scenario 1 – 221 BCE shows Qin, the snapshot used and the Yellow River period", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "前221");
  await expect(page.getByTestId("current-year")).toContainText("前221年");
  await expect(page.getByTestId("snapshot-banner")).toContainText("江山时序");
  await page.getByRole("tab", { name: "政权" }).click();
  await expect(page.getByTestId("polity-list")).toContainText("秦");
  await expect(page.getByTestId("physical-info")).toContainText("西汉故道期");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
});

test("scenario 2 – Tang protectorates are military administration, not direct rule", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "669");
  await page.getByRole("tab", { name: "政权" }).click();
  await page.getByTestId("polity-list").getByText("唐", { exact: true }).click();
  const detail = page.getByTestId("polity-detail");
  await expect(detail).toContainText("直接行政管辖");
  await expect(detail).toContainText("军事管辖");
});

test("keyboard and buttons step without a year 0", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "-1");
  await page.getByLabel("下一年").click();
  await expect(page.getByTestId("current-year")).toContainText("1年");
  await page.getByTestId("current-year").click();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("current-year")).toContainText("前1年");
});

test("scenario 3 – 1111: Song, Liao, Xixia and Dali coexist", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "1111");
  await page.getByRole("tab", { name: "政权" }).click();
  const list = page.getByTestId("polity-list");
  for (const n of ["宋", "辽", "西夏", "大理"]) await expect(list.getByText(n, { exact: true })).toBeVisible();
});

test("scenario 7 – Yellow River Explorer compares 1937 and 1939", async ({ page }) => {
  await page.goto("/yellow-river");
  await page.getByRole("button", { name: "1937/1939" }).click();
  await expect(page.getByTestId("yr-compare-metrics")).toContainText("花园口");
  await expect(page.getByTestId("yr-compare-metrics")).toContainText("不计算几何指标");
});

test("scenario 5 – multi-source comparison of the Yuan in 1280", async ({ page }) => {
  await page.goto("/compare");
  await page.getByRole("button", { name: "元朝西伯利亚（1280）" }).click();
  await expect(page.getByTestId("compare-metrics")).toContainText("IoU");
});

test("scenario 8 – 2026 territorial schematic with the South China Sea inset", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "2026");
  await expect(page.getByTestId("modern-info")).toContainText("中国疆域主张");
  await expect(page.getByTestId("scs-inset")).toBeVisible();
});

test("data sources page lists licences", async ({ page }) => {
  await page.goto("/sources");
  await expect(page.getByTestId("sources-page")).toContainText("GPL-3.0");
  await expect(page.getByTestId("sources-page")).toContainText("不可再分发");
});

test("scenario 9 – 1900: foreign spheres are hatched, labelled as not territory, and can be switched off", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "1900");
  await expect(page.getByTestId("foreign-note")).toContainText("不是领土");
  const legend = page.getByTestId("legend-foreign");
  await expect(legend).toContainText("德国势力范围");
  await expect(legend).toContainText("英国势力范围");
  await expect(legend).toContainText("势力范围不是领土");
  // the spheres never leak into the polity statistics
  await page.getByRole("tab", { name: "政权" }).click();
  await expect(page.getByTestId("polity-list")).not.toContainText("势力范围");
  await page.getByRole("tab", { name: "图层" }).click();
  await page.getByTestId("layer-toggle-foreign_spheres").click();
  await expect(page.getByTestId("foreign-note")).toHaveCount(0);
});

test("scenario 9b – the foreign layer follows the calendar: none before 1842 or in 1915, Japan holds Kiaochow in 1915", async ({ page }) => {
  await page.goto("/?perf=1");
  await goYear(page, "1700");
  await expect(page.getByTestId("legend-foreign")).toHaveCount(0);
  await goYear(page, "1914");
  await expect(page.getByTestId("foreign-note")).toBeVisible();
  await goYear(page, "1915");
  await expect(page.getByTestId("foreign-note")).toHaveCount(0); // German sphere ends with 1914
  await page.evaluate(() => (window as unknown as { __atlasPerf: { map: { jumpTo: (o: unknown) => void } } }).__atlasPerf.map.jumpTo({ center: [120.33, 36.09], zoom: 6 }));
  await page.waitForTimeout(1500);
  const pos = await page.evaluate(() => {
    const p = (window as unknown as { __atlasPerf: { map: { project: (c: number[]) => { x: number; y: number } } } }).__atlasPerf.map.project([120.33, 36.09]);
    return { x: p.x, y: p.y };
  });
  const box = (await page.getByTestId("atlas-map").first().boundingBox())!;
  await page.mouse.click(box.x + pos.x, box.y + pos.y);
  const popup = page.locator(".maplibregl-popup-content");
  await expect(popup).toContainText("胶州湾（租借）");
  await expect(popup).toContainText("当年由日本管治");
});

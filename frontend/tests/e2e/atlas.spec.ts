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

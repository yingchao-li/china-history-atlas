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

test("scenario 10 – dragging the timeline from a dynasty block keeps the released year (no jump back to the block start)", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "1985");
  const svg = page.getByRole("slider", { name: "年份时间轴" });
  const box = (await svg.boundingBox())!;
  // the cursor is drawn at the current year; press 24 px to its right, on a block of the period lane
  const cursorX = await page.evaluate(() => {
    const line = document.querySelector('[data-testid="timeline"] svg line[data-testid="timeline-cursor"]') as SVGLineElement;
    return line.getBoundingClientRect().x;
  });
  const y = box.y + 18 + 7;
  const startX = cursorX - 24;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - i * 6, y); // drag left, always over blocks
  await expect(page.getByTestId("scrub-chip")).toBeVisible();
  const previewed = await page.getByTestId("current-year").textContent();
  await page.mouse.up();
  await expect(page.getByTestId("scrub-chip")).toHaveCount(0);
  await page.waitForTimeout(600); // a stale click handler would fire on the block right after release
  const after = await page.getByTestId("current-year").textContent();
  expect(after).toBe(previewed);
  expect(after).not.toContain("前770");
  expect(after).not.toContain("1985年");
});

test("scenario 10b – a plain click on a dynasty block still jumps to the start of that period", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "1985");
  const block = page.locator('[data-testid="timeline"] [data-jump-year]').filter({ has: page.locator("title", { hasText: /^唐（/ }) }).first();
  const start = Number(await block.getAttribute("data-jump-year"));
  const b = (await block.locator("rect").first().boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId("current-year")).toContainText(start < 0 ? `前${-start}年` : `${start}年`);
});

type PerfWin = { __atlasPerf: { map: { getCenter: () => { lng: number; lat: number }; getZoom: () => number; jumpTo: (o: unknown) => void }; mapInits: number; mapRemoves: number; marks: { name: string; detail?: unknown }[] } };

test("scenario 11 – the Atlas map instance and camera survive a visit to another page, and show the year chosen meanwhile", async ({ page }) => {
  await page.goto("/?perf=1");
  await goYear(page, "1280");
  await page.waitForFunction(() => (window as unknown as PerfWin).__atlasPerf.map && (window as unknown as PerfWin).__atlasPerf.marks.some((m) => m.name === "map-idle"));
  await page.evaluate(() => (window as unknown as PerfWin).__atlasPerf.map.jumpTo({ center: [101.5, 30.2], zoom: 5.1 }));
  const state = () =>
    page.evaluate(() => {
      const p = (window as unknown as PerfWin).__atlasPerf;
      return { lng: p.map.getCenter().lng, lat: p.map.getCenter().lat, zoom: p.map.getZoom(), inits: p.mapInits, removes: p.mapRemoves };
    });
  const before = await state();

  await page.locator('nav a[href="/statistics"]').click();
  await expect(page.getByTestId("atlas-page")).toHaveAttribute("data-active", "false");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight"); // the arrow keys work on every page
  await expect(page.getByTestId("current-year")).toContainText("1285年");
  await page.locator('nav a[href="/"]').click();
  await expect(page.getByTestId("atlas-page")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("current-year")).toContainText("1285年");
  await page.waitForFunction(() => (window as unknown as PerfWin).__atlasPerf.marks.some((m) => m.name === "map-idle" && m.detail === 1285));

  const after = await state();
  expect(after.inits).toBe(before.inits);
  expect(after.removes).toBe(before.removes);
  expect(after.lng).toBeCloseTo(before.lng, 3);
  expect(after.lat).toBeCloseTo(before.lat, 3);
  expect(after.zoom).toBeCloseTo(before.zoom, 3);
  // the canvas is laid out again after being hidden
  const box = (await page.getByTestId("atlas-map").first().boundingBox())!;
  const canvas = (await page.locator(".maplibregl-canvas").first().boundingBox())!;
  expect(Math.abs(canvas.width - box.width)).toBeLessThan(2);
  expect(box.width).toBeGreaterThan(400);
});


test("scenario 12 – the sidebars fold away and the map takes the free space; toggles are disabled on other pages", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "618");
  const map = page.getByTestId("atlas-map").first();
  const before = (await map.boundingBox())!.width;
  await page.getByRole("button", { name: "切换左侧栏" }).click();
  await expect(page.getByTestId("left-panel")).toHaveAttribute("aria-hidden", "true");
  await page.waitForTimeout(600); // width transition
  const afterLeft = (await map.boundingBox())!.width;
  expect(afterLeft).toBeGreaterThan(before + 250);
  await page.getByRole("button", { name: "切换详情栏" }).click();
  await expect(page.getByTestId("right-panel")).toHaveAttribute("aria-hidden", "true");
  await page.waitForTimeout(600);
  expect((await map.boundingBox())!.width).toBeGreaterThan(afterLeft + 250);
  await expect(page.getByTestId("current-year")).toContainText("618");
  // unfold again; other pages do not have these sidebars, so the buttons are disabled there
  await page.getByRole("button", { name: "切换左侧栏" }).click();
  await page.getByRole("button", { name: "切换详情栏" }).click();
  await expect(page.getByTestId("left-panel")).toHaveAttribute("aria-hidden", "false");
  await page.getByRole("link", { name: "统计" }).click();
  await expect(page.getByRole("button", { name: "切换左侧栏" })).toBeDisabled();
});

test("scenario 13 – sources without a main polity still label the largest polities at low zoom, never placeholder areas", async ({ page }) => {
  await page.goto("/?perf=1");
  type Perf = { store: { getState: () => { setSource: (s: string) => void; setLayer: (id: string, p: object) => void } }; map: { jumpTo: (o: object) => void } };
  await page.evaluate(() => {
    const p = (window as unknown as { __atlasPerf: Perf }).__atlasPerf;
    p.store.getState().setSource("hb");
    p.store.getState().setLayer("territories", { labels: "low" }); // sparsest setting: only always-shown labels at low zoom
  });
  await goYear(page, "前300");
  await expect(page.getByTestId("snapshot-banner")).toContainText("historical-basemaps");
  await page.evaluate(() => (window as unknown as { __atlasPerf: Perf }).__atlasPerf.map.jumpTo({ center: [95, 35], zoom: 2.4 }));
  await page.waitForTimeout(800);
  const visible = page.locator(".atlas-label:visible");
  expect(await visible.count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".atlas-label:visible", { hasText: "周诸侯国" })).toHaveCount(1);
  await expect(page.locator(".atlas-label:visible", { hasText: "未命名" })).toHaveCount(0);
  // no polity is styled as the main dynasty when the source does not name one
  await expect(page.locator(".atlas-label--main:visible")).toHaveCount(0);
});

test("scenario 14 – population page: four regional records on one scale, comparable changes, sources", async ({ page }) => {
  await page.goto("/population");
  await expect(page.getByTestId("population-page")).toBeVisible();
  for (const id of ["ming_1393", "ming_1578", "census_2010", "census_2020"]) await expect(page.getByTestId(`density-${id}`)).toBeVisible();
  // divisions without a record are drawn (hatched), never coloured as density 0
  await expect(page.getByTestId("density-ming_1393").locator('path[data-region="贵州"]')).toHaveAttribute("fill", /url\(#na-/);
  // hover shows the numbers
  await page.getByTestId("density-ming_1393").locator('path[data-region="浙江"]').hover();
  await expect(page.getByRole("tooltip")).toContainText("浙江");
  await expect(page.getByRole("tooltip")).toContainText("1049 万");
  // the Ming comparison lists the decline of Zhejiang's registered persons
  const change = page.getByTestId("change-table");
  await expect(change.locator("tr", { hasText: "浙江" })).toContainText("-50.9%");
  await page.getByRole("tab", { name: "2010年 → 2020年" }).click();
  await expect(change.locator("tr", { hasText: "广东" })).toContainText("+20.8%");
  // records table with provenance
  await page.getByTestId("regional-table").getByRole("tab", { name: "1578年" }).click();
  await expect(page.getByTestId("regional-table")).toContainText("60,692,856");
  await expect(page.getByTestId("regional-table")).toContainText("大明会典");
});

test("scenario 15 – population map mode: regional density within ±10 years, N/A outside, popup with the record", async ({ page }) => {
  await page.goto("/?perf=1");
  await page.getByTestId("map-mode").selectOption("population");
  await goYear(page, "1500");
  const legend = page.getByTestId("population-legend");
  await expect(legend).toContainText("10年内没有分区户口记录");
  await legend.getByRole("button", { name: /1578/ }).click();
  await expect(page.getByTestId("current-year")).toContainText("1578");
  await expect(legend).toContainText("万历六年");
  await goYear(page, "1393");
  await expect(legend).toContainText("洪武二十六年");
  await page.evaluate(() => (window as unknown as { __atlasPerf: { map: { jumpTo: (o: unknown) => void } } }).__atlasPerf.map.jumpTo({ center: [118, 30], zoom: 4.5 }));
  await page.waitForTimeout(1200);
  const pos = await page.evaluate(() => {
    const p = (window as unknown as { __atlasPerf: { map: { project: (c: number[]) => { x: number; y: number } } } }).__atlasPerf.map.project([120.2, 29.6]);
    return { x: p.x, y: p.y };
  });
  const box = (await page.getByTestId("atlas-map").first().boundingBox())!;
  await page.mouse.click(box.x + pos.x, box.y + pos.y);
  const popup = page.locator('[data-testid="region-popup"]');
  await expect(popup).toContainText("浙江");
  await expect(popup).toContainText("10,487,567");
  await expect(popup).toContainText("有记载");
});

test("scenario 16 – labels fit the year: no 隋 in 784, no 金 in the Sixteen Kingdoms, outdated polities hatched and named as gone", async ({ page }) => {
  await page.goto("/?perf=1");
  type Perf = { store: { getState: () => { setSource: (s: string) => void } }; map: { jumpTo: (o: object) => void } };
  await page.evaluate(() => (window as unknown as { __atlasPerf: Perf }).__atlasPerf.store.getState().setSource("hb"));
  await goYear(page, "784");
  await expect(page.getByTestId("snapshot-banner")).toContainText("historical-basemaps");
  await expect(page.getByTestId("corrected-note")).toContainText("Sui Empire → 唐");
  await page.evaluate(() => (window as unknown as { __atlasPerf: Perf }).__atlasPerf.map.jumpTo({ center: [105, 35], zoom: 3 }));
  await page.waitForTimeout(600);
  await expect(page.locator(".atlas-label:visible", { hasText: /^隋/ })).toHaveCount(0);
  await expect(page.locator(".atlas-label:visible", { hasText: /^唐$/ })).toHaveCount(1);
  // carried forward from 700: the Göktürk khaganate had ended in 744
  await expect(page.getByTestId("stale-note")).toContainText("突厥");
  await expect(page.getByTestId("mislabelled-note")).toContainText("Sasanian Empire");
  await expect(page.locator(".atlas-label--stale:visible", { hasText: "突厥（744年已终）" })).toHaveCount(1);

  await goYear(page, "350");
  await expect(page.getByTestId("stale-note")).toContainText("西晋");
  await expect(page.locator(".atlas-label:visible", { hasText: /^金/ })).toHaveCount(0);
  await expect(page.locator(".atlas-label--stale:visible", { hasText: "西晋（316年已终）" })).toHaveCount(1);
  await page.getByRole("tab", { name: "政权" }).click();
  await page.getByTestId("polity-list").getByRole("button", { name: /西晋/ }).click();
  await expect(page.getByTestId("polity-label-note")).toContainText("316年终结");
});

test("scenario 17 – the data-source note can be hidden, a chip brings it back, and the choice survives a reload", async ({ page }) => {
  await page.goto("/");
  await goYear(page, "1000");
  await expect(page.getByTestId("snapshot-banner")).toBeVisible();
  await page.getByTestId("snapshot-banner-hide").click();
  await expect(page.getByTestId("snapshot-banner")).toHaveCount(0);
  await expect(page.getByTestId("snapshot-banner-chip")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("snapshot-banner-chip")).toBeVisible();
  await expect(page.getByTestId("snapshot-banner")).toHaveCount(0);
  await page.getByTestId("snapshot-banner-chip").click();
  await expect(page.getByTestId("snapshot-banner")).toBeVisible();
});

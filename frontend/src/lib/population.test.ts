import { changeColor, CHANGE_RAMP, classIndex, DENSITY_BREAKS, DENSITY_RAMP, densityColor, densityLegend, formatDensity, NA_FILL, nearestRegional, pickRegional } from "./population";
import { albers, fitAlbers, pathOf } from "./projection";
import type { RegionalSnapshot } from "@/types/atlas";

const snap = (id: string, year: number, window: [number, number]) => ({ id, year, display_window: window }) as unknown as RegionalSnapshot;
const SNAPS = [snap("ming_1393", 1393, [1388, 1403]), snap("ming_1578", 1578, [1568, 1588]), snap("census_2010", 2010, [2000, 2020]), snap("census_2020", 2020, [2010, 2026])];

describe("population classes", () => {
  it("bins densities on the log-spaced breaks", () => {
    expect(classIndex(0.5, DENSITY_BREAKS)).toBe(0);
    expect(classIndex(2, DENSITY_BREAKS)).toBe(1); // lower bound is inclusive
    expect(classIndex(99, DENSITY_BREAKS)).toBe(4);
    expect(classIndex(27000, DENSITY_BREAKS)).toBe(DENSITY_RAMP.length - 1);
    expect(DENSITY_RAMP.length).toBe(DENSITY_BREAKS.length + 1);
  });
  it("draws missing data as N/A, never as the lowest class", () => {
    expect(densityColor(null)).toBe(NA_FILL);
    expect(densityColor(undefined)).toBe(NA_FILL);
    expect(densityColor(0.1)).toBe(DENSITY_RAMP[0]);
    expect(NA_FILL).not.toBe(DENSITY_RAMP[0]);
  });
  it("keeps the diverging midpoint grey for small changes", () => {
    expect(changeColor(0)).toBe(CHANGE_RAMP[3]);
    expect(changeColor(-51)).toBe(CHANGE_RAMP[0]);
    expect(changeColor(120)).toBe(CHANGE_RAMP[6]);
    expect(changeColor(null)).toBe(NA_FILL);
  });
  it("labels the legend with the breaks", () => {
    const l = densityLegend("口/km²");
    expect(l).toHaveLength(DENSITY_RAMP.length);
    expect(l[0].label).toBe("< 2 口/km²");
    expect(l[l.length - 1].label).toBe("≥ 600");
  });
  it("formats densities with sensible precision", () => {
    expect(formatDensity(null)).toBe("N/A");
    expect(formatDensity(0.578)).toBe("0.58");
    expect(formatDensity(44.57)).toBe("44.6");
    expect(formatDensity(637.6)).toBe("638");
  });
});

describe("pickRegional (same rule as the API)", () => {
  it.each([
    [1380, null, null], [1388, "ming_1393", 5], [1403, "ming_1393", -10], [1404, null, null],
    [1500, null, null], [1588, "ming_1578", -10], [2000, "census_2010", 10], [2014, "census_2010", -4],
    [2015, "census_2020", 5], [2026, "census_2020", -6],
  ])("year %i → %s", (year, id, offset) => {
    const r = pickRegional(SNAPS, year);
    expect(r?.snapshot.id ?? null).toBe(id);
    expect(r?.offset ?? null).toBe(offset);
  });
  it("finds the nearest record outside every window", () => {
    expect(nearestRegional(SNAPS, 1500)?.id).toBe("ming_1578");
    expect(nearestRegional(SNAPS, 1200)?.id).toBe("ming_1393");
    expect(nearestRegional([], 1200)).toBeNull();
  });
});

describe("projection", () => {
  it("maps the central meridian to x = 0 and keeps north up", () => {
    expect(albers(105, 35)[0]).toBeCloseTo(0, 6);
    expect(albers(105, 40)[1]).toBeLessThan(albers(105, 30)[1]);
  });
  it("fits geometries inside the box", () => {
    const sq: GeoJSON.Polygon = { type: "Polygon", coordinates: [[[100, 20], [120, 20], [120, 40], [100, 40], [100, 20]]] };
    const fit = fitAlbers([sq], 200, 100, 5);
    for (const [lon, lat] of sq.coordinates[0]) {
      const [x, y] = fit.project(lon, lat);
      expect(x).toBeGreaterThanOrEqual(4.9);
      expect(x).toBeLessThanOrEqual(195.1);
      expect(y).toBeGreaterThanOrEqual(4.9);
      expect(y).toBeLessThanOrEqual(95.1);
    }
    expect(pathOf(sq, fit.project)).toMatch(/^M[\d.]+,[\d.]+(L[\d.]+,[\d.]+){4}Z$/);
  });
});

import type { ExpressionSpecification } from "maplibre-gl";
import type { RegionalSnapshot } from "@/types/atlas";

/**
 * Colour classes for population density and change (Phase II-D/E).
 *
 * Density: one hue (orange), light → dark, on log-spaced class breaks so a 1393 register (0.6–99 口/km²) and a
 * 2020 census (3–27 000 人/km²) share one scale. Orange, not blue, because the sea is blue.
 * Change: diverging blue (fewer) ↔ red (more) with a grey midpoint for −5 % … +5 %.
 * Ramps were checked with the data-viz validator (monotone lightness, ΔL ≥ 0.06, one hue per arm).
 */
export const DENSITY_BREAKS = [2, 5, 15, 40, 100, 250, 600] as const;
export const DENSITY_RAMP = ["#ffdec2", "#ffbf93", "#ff9f68", "#f38042", "#e06526", "#c94d13", "#a9380e", "#852a12"] as const;
export const CHANGE_BREAKS = [-50, -20, -5, 5, 20, 50] as const;
export const CHANGE_RAMP = ["#0065b4", "#4e90d2", "#9cc2ea", "#e5e5ea", "#e8ada5", "#df695c", "#ba362e"] as const;
export const NA_FILL = "#d9d9de";

export function classIndex(v: number, breaks: readonly number[]): number {
  let i = 0;
  while (i < breaks.length && v >= breaks[i]) i++;
  return i;
}

export const densityColor = (d: number | null | undefined): string => (d == null ? NA_FILL : DENSITY_RAMP[classIndex(d, DENSITY_BREAKS)]);
export const changeColor = (pct: number | null | undefined): string => (pct == null ? NA_FILL : CHANGE_RAMP[classIndex(pct, CHANGE_BREAKS)]);

export function densityLegend(unit: string): { color: string; label: string }[] {
  const b = DENSITY_BREAKS;
  return DENSITY_RAMP.map((color, i) => ({
    color,
    label: i === 0 ? `< ${b[0]}` : i === b.length ? `≥ ${b[b.length - 1]}` : `${b[i - 1]}–${b[i]}`,
  })).map((x, i) => (i === 0 ? { ...x, label: `${x.label} ${unit}` } : x));
}

export function changeLegend(): { color: string; label: string }[] {
  const b = CHANGE_BREAKS;
  const pct = (v: number) => `${v > 0 ? "+" : ""}${v}%`;
  return CHANGE_RAMP.map((color, i) => ({
    color,
    label: i === 0 ? `< ${pct(b[0])}` : i === b.length ? `≥ ${pct(b[b.length - 1])}` : `${pct(b[i - 1])} … ${pct(b[i])}`,
  }));
}

/** MapLibre `step` expression over the `density` property (no-record divisions are drawn by a separate layer). */
export const DENSITY_FILL_EXPR = [
  "step", ["to-number", ["get", "density"], 0],
  DENSITY_RAMP[0],
  ...DENSITY_BREAKS.flatMap((b, i) => [b, DENSITY_RAMP[i + 1]]),
] as unknown as ExpressionSpecification;

/**
 * The regional record the map shows for a year — same rule as the API (`/api/population/regional/at/{year}`):
 * the nearest record whose display window (±10 years, clipped to its outline snapshot) contains the year;
 * ties go to the later record. Returns null outside every window: the map then shows no regional density.
 */
export function pickRegional(snapshots: readonly RegionalSnapshot[] | undefined, year: number): { snapshot: RegionalSnapshot; offset: number } | null {
  let best: { snapshot: RegionalSnapshot; key: [number, number] } | null = null;
  for (const s of snapshots ?? []) {
    const [lo, hi] = s.display_window;
    if (year < lo || year > hi) continue;
    const key: [number, number] = [Math.abs(s.year - year), -s.year];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { snapshot: s, key };
  }
  return best ? { snapshot: best.snapshot, offset: best.snapshot.year - year } : null;
}

export function nearestRegional(snapshots: readonly RegionalSnapshot[] | undefined, year: number): RegionalSnapshot | null {
  let best: RegionalSnapshot | null = null;
  for (const s of snapshots ?? []) {
    if (!best || Math.abs(s.year - year) < Math.abs(best.year - year) || (Math.abs(s.year - year) === Math.abs(best.year - year) && s.year > best.year)) best = s;
  }
  return best;
}

export function formatDensity(d: number | null | undefined): string {
  if (d == null) return "N/A";
  if (d >= 1000) return d.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
  if (d >= 100) return d.toFixed(0);
  if (d >= 10) return d.toFixed(1);
  return d.toFixed(2);
}

export function formatPersons(n: number | null | undefined): string {
  if (n == null) return "N/A";
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)} 万`;
  return n.toLocaleString("zh-CN");
}

export const CONFIDENCE_ZH: Record<string, string> = { high: "高", medium: "中", low: "低" };

/** Historical-year helpers. Years are signed integers; -221 = 221 BCE; there is no year 0. */
export const MIN_YEAR = -770;
export const MAX_YEAR = 2026;

export function toAstro(y: number): number {
  if (y === 0) throw new Error("year 0 does not exist");
  return y < 0 ? y + 1 : y;
}
export function fromAstro(a: number): number {
  return a <= 0 ? a - 1 : a;
}
export function addYears(y: number, d: number): number {
  return fromAstro(toAstro(y) + d);
}
export function clampYear(y: number): number {
  const c = Math.min(MAX_YEAR, Math.max(MIN_YEAR, Math.round(y)));
  return c === 0 ? 1 : c;
}
/** Step through the calendar skipping year 0 and staying inside the supported range. */
export function stepYear(y: number, d: number): number {
  return clampYear(addYears(y, d));
}
export function yearsBetween(a: number, b: number): number {
  return toAstro(b) - toAstro(a);
}
export function totalYears(): number {
  return yearsBetween(MIN_YEAR, MAX_YEAR) + 1;
}
/** Position (0..1) of a year on a linear astronomical scale. */
export function yearToFraction(y: number, lo = MIN_YEAR, hi = MAX_YEAR): number {
  return (toAstro(y) - toAstro(lo)) / (toAstro(hi) - toAstro(lo));
}
export function fractionToYear(f: number, lo = MIN_YEAR, hi = MAX_YEAR): number {
  const a = toAstro(lo) + f * (toAstro(hi) - toAstro(lo));
  return clampYear(fromAstro(Math.round(a)));
}
export function formatYear(y: number | null | undefined, lang: "zh" | "en" = "zh"): string {
  if (y === null || y === undefined) return "—";
  if (y <= -99999) return lang === "zh" ? "上古" : "open";
  if (y >= 99999) return lang === "zh" ? "今" : "present";
  if (lang === "zh") return y < 0 ? `前${-y}年` : `${y}年`;
  return y < 0 ? `${-y} BCE` : `${y} CE`;
}
/** Parse user input such as "-221", "前221", "221 BCE", "公元前221年", "1855". */
export function parseYearInput(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "").replace(/年$/, "");
  if (!s) return null;
  let m = s.match(/^(?:公元)?前(\d{1,4})$/);
  if (m) return -Number(m[1]);
  m = s.match(/^(\d{1,4})(?:BCE|BC|bce|bc)$/);
  if (m) return -Number(m[1]);
  m = s.match(/^(?:公元)?(-?\d{1,4})(?:CE|AD|ce|ad)?$/);
  if (m) {
    const n = Number(m[1]);
    return n === 0 ? null : n;
  }
  return null;
}
/** Inclusive end year of a half-open interval [from, to). */
export function lastYearOf(validTo: number): number {
  return addYears(validTo, -1);
}

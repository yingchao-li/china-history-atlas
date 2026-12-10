/**
 * Label ranking for polity names within one snapshot.
 *
 * `rank` decides visibility (0 = shown at every zoom unless labels are switched off; higher ranks need more zoom or
 * a denser label setting, see MarkerSet.updateVisibility). `tier` decides the typography.
 *
 * Rules:
 *  - The main polity of the snapshot (`is_main`) is always shown and gets the large "main" style.
 *  - The ALWAYS_SHOWN largest other named polities are always shown too. This matters for sources that never mark a
 *    main polity (historical-basemaps, Toolbay): without it a low zoom level hid every polity name. They get the
 *    "major" style, so no polity is styled as the main dynasty unless the source says so.
 *  - Placeholder areas ("（未命名区域）", "（未识别色块）" …) never take one of those slots and only appear at the
 *    densest setting.
 *  - Everything else is tiered by its area rank among the named polities.
 */
export const ALWAYS_SHOWN = 5;

export type LabelTier = "main" | "major" | "minor";

export interface LabelCandidate {
  name: string;
  isMain?: boolean;
  /** Area used for ordering; candidates must be passed sorted by area, largest first. */
  area?: number | null;
}

const PLACEHOLDER = /^\s*[（(].*(未命名|未识别|不明|unnamed|unidentified|unknown).*[）)]\s*$/i;

export function isPlaceholderName(name: string | null | undefined): boolean {
  return !name || !name.trim() || PLACEHOLDER.test(name);
}

export function territoryLabelRanks(cands: LabelCandidate[]): { rank: number; tier: LabelTier }[] {
  let named = 0;
  return cands.map((c) => {
    if (c.isMain) return { rank: 0, tier: "main" as const };
    if (isPlaceholderName(c.name)) return { rank: 4, tier: "minor" as const };
    const i = named++;
    if (i < ALWAYS_SHOWN) return { rank: 0, tier: "major" as const };
    const rank = i < 10 ? 1 : i < 18 ? 2 : i < 32 ? 3 : 4;
    return { rank, tier: rank <= 2 ? ("major" as const) : ("minor" as const) };
  });
}

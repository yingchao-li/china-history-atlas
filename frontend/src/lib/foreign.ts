import type {
  ForeignInfluence, ForeignPointProps, ForeignPowerId, ForeignYear, SphereProps,
} from "@/types/atlas";

/** `[valid_from, valid_to)` in whole calendar years, same rule as the backend. */
export const inYear = (from: number, to: number, year: number) => from <= year && year < to;

export const SPHERE_KIND_ZH: Record<string, string> = {
  sphere: "势力范围",
  railway_sphere: "铁路势力范围",
  divided: "日俄分割线（省内）",
  interest: "特殊利益区",
  treaty_restraint: "英俄互不干涉（不是势力范围）",
};

export const POINT_KIND_ZH: Record<string, string> = {
  cession: "割让地",
  leased_territory: "租借地",
  treaty_administration: "条约管治地",
  treaty_port: "通商口岸",
};

export const CONFIDENCE_ZH: Record<string, string> = { high: "高", medium: "中", low: "低", unknown: "未知" };

/** Outer bounds of the dataset (Treaty of Nanking 1842 … Macau 1999). The payload's own `year_range` is
 *  authoritative; these only decide whether it is worth requesting the payload at all. */
export const FOREIGN_FIRST_YEAR = 1842;
export const FOREIGN_END_YEAR = 2000;

export function inForeignRange(data: ForeignInfluence | undefined | null, year: number) {
  return !!data && year >= data.year_range[0] && year < data.year_range[1];
}

/** Filter the static payload to one year. Never mutates `data`; returns `null` outside the covered range. */
export function foreignForYear(data: ForeignInfluence | undefined | null, year: number): ForeignYear | null {
  if (!data || !inForeignRange(data, year)) return null;
  const colour = (p: ForeignPowerId | undefined) => (p && data.powers[p]?.color) || "#8a8f91";

  const spheres = data.spheres.features
    .filter((f) => inYear(f.properties.valid_from, f.properties.valid_to, year))
    .map((f) => ({ ...f, properties: { ...f.properties, _color: colour(f.properties.power) } }));

  const points: ForeignYear["points"]["features"] = [];
  for (const f of data.points.features) {
    const p = f.properties as ForeignPointProps;
    if (!inYear(p.valid_from, p.valid_to, year)) continue;
    // leased and ceded territories change hands: the holder is the phase that covers the year
    const phase = p.phases?.find((ph) => inYear(ph.from, ph.to, year));
    if (p.phases && !phase) continue;
    points.push({
      ...f,
      properties: { ...p, holder: phase?.holder, status_zh: phase?.status_zh, _color: colour(phase?.holder) },
    });
  }

  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  return {
    powers: data.powers,
    instruments: data.instruments,
    sources: data.sources,
    warning_zh: data.meta.warning_zh,
    spheres: { type: "FeatureCollection", features: spheres },
    points: { type: "FeatureCollection", features: points },
    spherePowers: uniq(spheres.map((f) => f.properties.power)),
    pointPowers: uniq(points.flatMap((f) => (f.properties.holder ? [f.properties.holder] : []))),
    hasPorts: points.some((f) => f.properties.kind === "treaty_port"),
    hasTerritories: points.some((f) => f.properties.kind !== "treaty_port"),
  };
}

export type SphereFeatureProps = SphereProps & { _color: string };

/** Identity of what is on the map. Two years with the same signature need no `setData`. */
export function foreignSignature(fy: ForeignYear | null): string {
  if (!fy) return "none";
  const sp = fy.spheres.features.map((f) => f.properties.id).join(",");
  const pt = fy.points.features.map((f) => `${f.properties.id}:${f.properties.holder ?? ""}`).join(",");
  return `${sp}|${pt}`;
}

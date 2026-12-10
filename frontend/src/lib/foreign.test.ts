import { describe, expect, it } from "vitest";
import { LAYER_ORDER_DEFAULT, mergeLayerOrder } from "@/stores/atlasStore";
import type { ForeignInfluence, ForeignPointProps, SphereProps } from "@/types/atlas";
import { foreignForYear, foreignSignature, inYear } from "./foreign";

const prov = {
  temporal_precision: "year", spatial_precision: "test", confidence_level: "medium", reconstruction_method: "test",
  data_label: "Approximate", is_territory: false as const, control_type: null, counts_in_polity_area: false as const,
  source_id: "curated:foreign_influence", source_ids: [], source_url: "https://example.org", citation: "", license: "", notes_zh: null,
};
const sphere = (id: string, power: SphereProps["power"], from: number, to: number): GeoJSON.Feature<GeoJSON.Polygon, SphereProps> => ({
  type: "Feature", id,
  geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  properties: { ...prov, id, layer: "foreign_sphere", kind: "sphere", power, powers: [power], name_zh: id, name_en: id, provinces: [], partial_provinces: [], valid_from: from, valid_to: to, basis_zh: "", label: [0.5, 0.5] },
});
const point = (id: string, kind: ForeignPointProps["kind"], from: number, to: number, phases?: ForeignPointProps["phases"]): GeoJSON.Feature<GeoJSON.Point, ForeignPointProps> => ({
  type: "Feature", id,
  geometry: { type: "Point", coordinates: [120, 36] },
  properties: { ...prov, id, layer: kind === "treaty_port" ? "treaty_port" : "foreign_territory", kind, name_zh: id, name_en: id, valid_from: from, valid_to: to, phases },
});

const data: ForeignInfluence = {
  meta: { id: "t", title_zh: "", title_en: "", version: "1", verified_on: "", scope_zh: "", warning_zh: "不是领土", warning_en: "", year_rule: "", license: "", data_labels: [] },
  year_range: [1842, 2000],
  powers: {
    britain: { name_zh: "英国", name_en: "UK", color: "#2f6db5" }, russia: { name_zh: "俄国", name_en: "RU", color: "#b5473a" },
    germany: { name_zh: "德国", name_en: "DE", color: "#4b5563" }, france: { name_zh: "法国", name_en: "FR", color: "#7a4fb0" },
    japan: { name_zh: "日本", name_en: "JP", color: "#d98a1f" }, portugal: { name_zh: "葡萄牙", name_en: "PT", color: "#3b8f5a" },
    shared: { name_zh: "共同", name_en: "shared", color: "#8a6d8f" },
  },
  instruments: {}, sources: {}, geometry_snapshot: "s_qing_g",
  spheres: { type: "FeatureCollection", features: [sphere("de", "germany", 1898, 1915), sphere("ru", "russia", 1896, 1905)] },
  points: {
    type: "FeatureCollection",
    features: [
      point("kiaochow", "leased_territory", 1898, 1923, [
        { from: 1898, to: 1915, holder: "germany", status_zh: "德国租借" },
        { from: 1915, to: 1923, holder: "japan", status_zh: "日本占领" },
      ]),
      point("port", "treaty_port", 1843, 1944),
    ],
  },
};

describe("inYear", () => {
  it("is half open: the end year itself is excluded", () => {
    expect(inYear(1898, 1915, 1898)).toBe(true);
    expect(inYear(1898, 1915, 1914)).toBe(true);
    expect(inYear(1898, 1915, 1915)).toBe(false);
  });
});

describe("foreignForYear", () => {
  it("returns null outside the dataset range or without data", () => {
    expect(foreignForYear(data, 1841)).toBeNull();
    expect(foreignForYear(data, 2000)).toBeNull();
    expect(foreignForYear(undefined, 1900)).toBeNull();
  });

  it("filters spheres by year and colours them by power", () => {
    const y1900 = foreignForYear(data, 1900)!;
    expect(y1900.spheres.features.map((f) => f.properties.id).sort()).toEqual(["de", "ru"]);
    expect(y1900.spheres.features.find((f) => f.properties.id === "de")!.properties._color).toBe("#4b5563");
    expect(y1900.spherePowers.sort()).toEqual(["germany", "russia"]);
    expect(foreignForYear(data, 1906)!.spheres.features.map((f) => f.properties.id)).toEqual(["de"]);
    expect(foreignForYear(data, 1850)!.spheres.features).toHaveLength(0);
  });

  it("picks the holder of a leased territory from the phase covering the year", () => {
    const holder = (y: number) => foreignForYear(data, y)!.points.features.find((f) => f.properties.id === "kiaochow")?.properties.holder;
    expect(holder(1898)).toBe("germany");
    expect(holder(1914)).toBe("germany");
    expect(holder(1915)).toBe("japan"); // the year of the change belongs to the new holder
    expect(holder(1922)).toBe("japan");
    expect(holder(1923)).toBeUndefined();
  });

  it("reports what the legend needs", () => {
    const y = foreignForYear(data, 1900)!;
    expect(y.hasPorts).toBe(true);
    expect(y.hasTerritories).toBe(true);
    expect(foreignForYear(data, 1850)!.hasTerritories).toBe(false);
  });

  it("does not mutate the source payload", () => {
    const before = JSON.stringify(data);
    foreignForYear(data, 1915);
    expect(JSON.stringify(data)).toBe(before);
  });

  it("signature only changes when what is drawn changes", () => {
    const sig = (y: number) => foreignSignature(foreignForYear(data, y));
    expect(sig(1900)).toBe(sig(1901));
    expect(sig(1904)).not.toBe(sig(1905)); // russian sphere ends
    expect(sig(1914)).not.toBe(sig(1915)); // holder of Kiaochow and German sphere change
    expect(foreignSignature(null)).toBe("none");
  });
});

describe("mergeLayerOrder", () => {
  it("keeps a saved order and slots in layers added later", () => {
    const old = LAYER_ORDER_DEFAULT.filter((id) => !id.startsWith("foreign_") && id !== "treaty_ports").reverse();
    const merged = mergeLayerOrder(old);
    expect(new Set(merged)).toEqual(new Set(LAYER_ORDER_DEFAULT));
    expect(merged).toHaveLength(LAYER_ORDER_DEFAULT.length);
    expect(merged.filter((id) => !id.startsWith("foreign_") && id !== "treaty_ports")).toEqual(old);
  });
  it("drops unknown or repeated ids and falls back to the default order", () => {
    expect(mergeLayerOrder(["territories", "territories", "nope"])).toContain("territories");
    expect(mergeLayerOrder(["territories", "territories", "nope"]).filter((x) => x === "territories")).toHaveLength(1);
    expect(mergeLayerOrder(undefined)).toEqual(LAYER_ORDER_DEFAULT);
  });
});

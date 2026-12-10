import { describe, expect, it } from "vitest";
import { LayerCache, Lru } from "./layerCache";

const fc = (n: number) => Array.from({ length: n }, (_, i) => ({ type: "Feature", properties: { id: i }, geometry: null }));
const full = (version: string, n = 2) => ({ type: "FeatureCollection", features: fc(n), version });
const slim = (version: string, extra: Record<string, unknown> = {}) => ({ type: "FeatureCollection", version, unchanged: true, ...extra });

describe("Lru", () => {
  it("evicts the least recently used and lists most recent first", () => {
    const l = new Lru<number>(2);
    l.set("a", 1);
    l.set("b", 2);
    l.get("a"); // a is now the most recent
    l.set("c", 3);
    expect(l.has("b")).toBe(false);
    expect(l.keys()).toEqual(["c", "a"]);
  });
});

describe("LayerCache.absorb", () => {
  it("restores unchanged layers with the identical features array and keeps per-year metadata", () => {
    const c = new LayerCache();
    const r1: any = { year: 1, territories: { ...full("t1"), resolution: { snapshot_id: "s1", requested_year: 1 } }, cities: full("c1") };
    const s1 = c.absorb(r1);
    expect(s1.fetched.sort()).toEqual(["cities", "territories"]);

    const r2: any = { year: 2, territories: slim("t1", { resolution: { snapshot_id: "s1", requested_year: 2 } }), cities: full("c2", 3) };
    const s2 = c.absorb(r2);
    expect(s2.reused).toEqual(["territories"]);
    expect(s2.fetched).toEqual(["cities"]);
    expect(r2.territories.features).toBe(r1.territories.features); // same object ⇒ the map can skip setData
    expect(r2.territories.resolution.requested_year).toBe(2); // fresh metadata is not overwritten by the cache
    expect(r2.territories.unchanged).toBeUndefined();
    expect(r2.cities.features).not.toBe(r1.cities.features);
  });

  it("keeps identity when a full layer arrives for a version that is already cached", () => {
    const c = new LayerCache();
    const a: any = { year: 1, regions: full("r1", 3) };
    c.absorb(a);
    const b: any = { year: 5, regions: full("r1", 3) }; // e.g. the client did not advertise that version
    c.absorb(b);
    expect(b.regions.features).toBe(a.regions.features);
  });

  it("reports layers the cache no longer holds so the caller can refetch", () => {
    const c = new LayerCache();
    const r: any = { year: 3, territories: slim("gone") };
    const s = c.absorb(r);
    expect(s.missing).toEqual(["territories"]);
    expect(r.territories.unchanged).toBe(true);
  });

  it("restores the Yellow River features and mouths together, and nested modern layers separately", () => {
    const c = new LayerCache();
    const a: any = {
      year: 1950,
      yellow_river: { year: 1950, features: { type: "FeatureCollection", features: fc(1) }, mouths: [{ lon: 1, lat: 2 }], version: "y1", period: "p" },
      modern: { year: 1950, available: true, claim: full("m1"), maritime_claim: full("mm1") },
    };
    c.absorb(a);
    const b: any = {
      year: 1951,
      yellow_river: { year: 1951, version: "y1", unchanged: true, period: "p" },
      modern: { year: 1951, available: true, claim: slim("m1"), maritime_claim: full("mm2") },
    };
    const s = c.absorb(b);
    expect(b.yellow_river.features).toBe(a.yellow_river.features);
    expect(b.yellow_river.mouths).toBe(a.yellow_river.mouths);
    expect(b.yellow_river.year).toBe(1951);
    expect(b.modern.claim.features).toBe(a.modern.claim.features);
    expect(s.reused.sort()).toEqual(["modern.claim", "yellow_river"]);
    expect(s.fetched).toEqual(["modern.maritime_claim"]);
  });

  it("does not mix layers: the same version string under another layer name is a different entry", () => {
    const c = new LayerCache();
    c.absorb({ year: 1, rivers: full("same"), lakes: full("other") } as any);
    const r: any = { year: 2, lakes: slim("same") };
    expect(c.absorb(r).missing).toEqual(["lakes"]);
  });
});

describe("LayerCache.haveParam", () => {
  it("is empty for a cold cache and lists most recent versions first within the advertised limit", () => {
    const c = new LayerCache();
    expect(c.haveParam()).toBe("");
    for (let i = 0; i < 9; i++) c.absorb({ year: i, territories: full(`t${i}a${i}`.padEnd(8, "0")) } as any);
    const have = c.haveParam().split(",");
    expect(have).toHaveLength(6); // territories advertise 6 of the 10 it keeps
    expect(have[0]).toBe("territories:t8a80000");
    expect(c.sizes().territories).toBe(9);
  });

  it("evicts beyond the keep limit and stays within the server's limits", () => {
    const c = new LayerCache();
    for (let i = 0; i < 30; i++) {
      c.absorb({
        year: i,
        territories: full(`t${i}`), regions: full(`r${i}`), cities: full(`c${i}`), events: full(`e${i}`), rivers: full(`v${i}`),
        lakes: full(`l${i}`), coastlines: full(`k${i}`), walls: full(`w${i}`), canals: full(`n${i}`), routes: full(`u${i}`),
        yellow_river: { year: i, version: `y${i}`, features: { type: "FeatureCollection", features: [] }, mouths: [] },
        modern: { claim: full(`mc${i}`), control: full(`mo${i}`), disputed: full(`md${i}`), maritime_claim: full(`mm${i}`) },
      } as any);
    }
    expect(c.sizes().territories).toBe(10);
    expect(c.sizes().rivers).toBe(6);
    const have = c.haveParam();
    expect(have.split(",").length).toBeLessThanOrEqual(80);
    expect(have.length).toBeLessThan(2400);
  });
});

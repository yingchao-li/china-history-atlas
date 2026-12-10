import { ALWAYS_SHOWN, isPlaceholderName, territoryLabelRanks, type LabelCandidate } from "./labelRanks";

const polities = (n: number, mainAt = -1): LabelCandidate[] =>
  Array.from({ length: n }, (_, i) => ({ name: `P${i}`, area: 1000 - i, isMain: i === mainAt }));

describe("territoryLabelRanks", () => {
  it("always shows the largest polities when the source marks no main polity", () => {
    const r = territoryLabelRanks(polities(40));
    // the top ALWAYS_SHOWN are visible at every zoom (rank 0) …
    expect(r.slice(0, ALWAYS_SHOWN).every((x) => x.rank === 0)).toBe(true);
    // … but none of them is styled as "the" dynasty
    expect(r.some((x) => x.tier === "main")).toBe(false);
    expect(r[ALWAYS_SHOWN].rank).toBe(1);
    expect(r[39].rank).toBe(4);
  });

  it("keeps the main polity and still guarantees the largest others", () => {
    const r = territoryLabelRanks(polities(20, 0));
    expect(r[0]).toEqual({ rank: 0, tier: "main" });
    // the main polity does not use up a slot: the five largest *other* polities are always shown as well
    expect(r.slice(1, 1 + ALWAYS_SHOWN).every((x) => x.rank === 0 && x.tier === "major")).toBe(true);
    expect(r[1 + ALWAYS_SHOWN].rank).toBe(1);
    // a small main polity is still shown at every zoom
    expect(territoryLabelRanks(polities(20, 15))[15]).toEqual({ rank: 0, tier: "main" });
  });

  it("does not spend the guaranteed slots on placeholder areas", () => {
    const cands: LabelCandidate[] = [
      { name: "（未命名区域）", area: 9000 },
      { name: "（未识别色块）", area: 8000 },
      ...polities(6),
    ];
    const r = territoryLabelRanks(cands);
    expect(r[0]).toEqual({ rank: 4, tier: "minor" });
    expect(r[1]).toEqual({ rank: 4, tier: "minor" });
    expect(r.slice(2, 2 + ALWAYS_SHOWN).every((x) => x.rank === 0)).toBe(true);
    expect(r[2 + ALWAYS_SHOWN].rank).toBe(1);
  });

  it("recognises placeholder names", () => {
    expect(isPlaceholderName("（未命名区域）")).toBe(true);
    expect(isPlaceholderName("(unnamed)")).toBe(true);
    expect(isPlaceholderName("")).toBe(true);
    expect(isPlaceholderName("(吴三桂)")).toBe(false);
    expect(isPlaceholderName("西藏（和硕特汗政权）")).toBe(false);
  });
});

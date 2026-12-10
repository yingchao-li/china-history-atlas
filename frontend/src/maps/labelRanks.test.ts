import { territoryLabelRank } from "./labelRanks";

describe("territoryLabelRank", () => {
  it("keeps explicit main polities at the highest priority", () => {
    expect(territoryLabelRank(true, 20, true)).toBe(0);
    expect(territoryLabelRank(false, 0, true)).toBe(1);
  });

  it("promotes the largest labels when a snapshot has no main polity", () => {
    expect(territoryLabelRank(false, 0, false)).toBe(0);
    expect(territoryLabelRank(false, 5, false)).toBe(0);
    expect(territoryLabelRank(false, 6, false)).toBe(1);
    expect(territoryLabelRank(false, 13, false)).toBe(1);
    expect(territoryLabelRank(false, 14, false)).toBe(2);
  });
});

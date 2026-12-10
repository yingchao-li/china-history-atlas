import { CONTROL_STYLES, hashColor, POLITY_PALETTE } from "./colors";
import { formatArea, formatCount } from "./utils";

describe("formatting", () => {
  it("formats areas and N/A", () => {
    expect(formatArea(null)).toBe("N/A");
    expect(formatArea(12_500_000)).toBe("12.50 百万 km²");
    expect(formatArea(250_000)).toBe("25.0 万 km²");
    expect(formatArea(900)).toBe("900 km²");
  });
  it("formats counts", () => {
    expect(formatCount(undefined)).toBe("N/A");
    expect(formatCount(1_411_778_724)).toBe("14.12 亿");
    expect(formatCount(52_919_309)).toBe("5291.9 万");
  });
  it("assigns stable colours and styles every control type", () => {
    expect(hashColor("唐")).toBe(hashColor("唐"));
    expect(POLITY_PALETTE).toContain(hashColor("元"));
    expect(Object.keys(CONTROL_STYLES)).toHaveLength(9);
    expect(CONTROL_STYLES.tributary_relationship.fillOpacity).toBeLessThan(CONTROL_STYLES.direct_administrative.fillOpacity);
  });
});

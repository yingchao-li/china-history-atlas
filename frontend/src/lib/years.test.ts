import { addYears, clampYear, formatYear, fractionToYear, parseYearInput, stepYear, totalYears, yearToFraction, yearsBetween } from "./years";

describe("historical years", () => {
  it("has 2796 years and no year 0", () => {
    expect(totalYears()).toBe(2796);
    expect(addYears(-1, 1)).toBe(1);
    expect(addYears(1, -1)).toBe(-1);
    expect(yearsBetween(-1, 1)).toBe(1);
  });
  it("clamps and steps within range", () => {
    expect(clampYear(0)).toBe(1);
    expect(clampYear(-9999)).toBe(-770);
    expect(clampYear(9999)).toBe(2026);
    expect(stepYear(2026, 5)).toBe(2026);
    expect(stepYear(-2, 3)).toBe(2);
  });
  it("formats in both languages", () => {
    expect(formatYear(-221)).toBe("前221年");
    expect(formatYear(1855, "en")).toBe("1855 CE");
    expect(formatYear(-221, "en")).toBe("221 BCE");
    expect(formatYear(null)).toBe("—");
  });
  it("parses user input", () => {
    expect(parseYearInput("前221")).toBe(-221);
    expect(parseYearInput("公元前770年")).toBe(-770);
    expect(parseYearInput("221 BCE")).toBe(-221);
    expect(parseYearInput("-221")).toBe(-221);
    expect(parseYearInput("1855年")).toBe(1855);
    expect(parseYearInput("0")).toBeNull();
    expect(parseYearInput("abc")).toBeNull();
  });
  it("maps years to timeline fractions and back", () => {
    expect(yearToFraction(-770)).toBe(0);
    expect(yearToFraction(2026)).toBe(1);
    for (const y of [-770, -221, -1, 1, 618, 2026]) expect(fractionToYear(yearToFraction(y))).toBe(y);
  });
});

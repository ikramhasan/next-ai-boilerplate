import { describe, expect, it } from "vitest";
import { formatShare } from "./usage-format";
import { daysBetween, parseUsageRange, usageRangeWindow } from "./usage-range";

describe("usage ranges", () => {
  it("parses ?range= and falls back to 30 days", () => {
    expect(parseUsageRange("7d")).toBe("7d");
    expect(parseUsageRange(["90d", "7d"])).toBe("90d");
    expect(parseUsageRange("1y")).toBe("30d");
    expect(parseUsageRange(undefined)).toBe("30d");
  });

  it("covers whole UTC days ending with today", () => {
    const now = new Date(Date.UTC(2026, 11, 14, 23, 59));
    const { from, to } = usageRangeWindow("7d", now);
    expect(from.toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(daysBetween(from, to)).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
    ]);
  });
});

describe("formatShare", () => {
  it("never rounds a part to 0% or 100%", () => {
    expect(formatShare(0, "en")).toBe("0%");
    expect(formatShare(0.004, "en")).toBe("<1%");
    expect(formatShare(0.4249, "en")).toBe("42%");
    expect(formatShare(0.996, "en")).toBe(">99%");
    expect(formatShare(1, "en")).toBe("100%");
  });
});

describe("formatShare in Bengali", () => {
  it("uses Bengali digits", () => {
    expect(formatShare(0.4249, "bn")).toBe("৪২%");
  });
});

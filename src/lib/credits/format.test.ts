import { describe, expect, it } from "vitest";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { formatCredits } from "./format";

const credits = (n: number) => Math.round(n * MICRO_CREDITS_PER_CREDIT);

describe("formatCredits", () => {
  it("shows zero as 0", () => {
    expect(formatCredits(0)).toBe("0");
    expect(formatCredits(-0)).toBe("0");
  });

  it("uses whole numbers with separators from 100 up", () => {
    expect(formatCredits(credits(100))).toBe("100");
    expect(formatCredits(credits(1250))).toBe("1,250");
    expect(formatCredits(credits(1250.4))).toBe("1,250");
    expect(formatCredits(credits(12_345_678))).toBe("12,345,678");
  });

  it("uses up to one decimal from 10 to under 100", () => {
    expect(formatCredits(credits(10))).toBe("10");
    expect(formatCredits(credits(12))).toBe("12");
    expect(formatCredits(credits(12.44))).toBe("12.4");
    expect(formatCredits(credits(99.94))).toBe("99.9");
  });

  it("uses up to two decimals under 10", () => {
    expect(formatCredits(credits(1))).toBe("1");
    expect(formatCredits(credits(3.5))).toBe("3.5");
    expect(formatCredits(credits(3.25))).toBe("3.25");
    expect(formatCredits(credits(0.04))).toBe("0.04");
    expect(formatCredits(credits(0.1))).toBe("0.1");
    expect(formatCredits(credits(0.01))).toBe("0.01");
    expect(formatCredits(credits(9.99))).toBe("9.99");
  });

  it("moves to the next band when rounding reaches it", () => {
    expect(formatCredits(credits(9.996))).toBe("10");
    expect(formatCredits(credits(99.96))).toBe("100");
  });

  it("shows a non-zero amount under 0.01 as <0.01", () => {
    expect(formatCredits(1)).toBe("<0.01");
    expect(formatCredits(credits(0.0099))).toBe("<0.01");
  });

  it("puts a true minus sign (U+2212) on negatives", () => {
    expect(formatCredits(-credits(3.25))).toBe("−3.25");
    expect(formatCredits(-credits(3.5))).toBe("−3.5");
    expect(formatCredits(-credits(1250))).toBe("−1,250");
    expect(formatCredits(-1)).toBe("−<0.01");
    expect(formatCredits(-credits(2))).not.toContain("-");
  });

  it("treats non-finite input as zero", () => {
    expect(formatCredits(Number.NaN)).toBe("0");
  });
});

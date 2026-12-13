import { describe, expect, it } from "vitest";
import { formatCost, formatTokens } from "./format.ts";

describe("formatCost", () => {
  it.each([
    [0, "$0.00"],
    // Under a dollar: two significant digits, at least two decimals.
    [12_900_000, "$0.013"],
    [4_200_000, "$0.0042"],
    [500_000_000, "$0.50"],
    [123_000_000, "$0.12"],
    [99_900_000, "$0.10"],
    // One cached Haiku token rounds below the floor.
    [10, "<$0.000001"],
    [13_000, "$0.000013"],
    [1000, "$0.000001"],
    [10_000_000, "$0.01"],
    // A dollar and up: two decimals.
    [999_000_000, "$1.00"],
    [1_234_567_000_000, "$1,234.57"],
    [-4_200_000, "-$0.0042"],
  ])("formats %i nUSD as %s", (nanoUsd, expected) => {
    expect(formatCost(nanoUsd)).toBe(expected);
  });
});

describe("formatTokens", () => {
  it.each([
    [0, "0"],
    [950, "950"],
    [1234, "1.2K"],
    [12_345, "12.3K"],
    [1_500_000, "1.5M"],
  ])("formats %i as %s", (count, expected) => {
    expect(formatTokens(count)).toBe(expected);
  });
});

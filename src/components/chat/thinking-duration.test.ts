import { describe, expect, it } from "vitest";
import { formatThinkingDuration } from "./thinking-duration";

describe("formatThinkingDuration", () => {
  it("says less than a second for near-instant reasoning", () => {
    expect(formatThinkingDuration(0)).toBe("less than a second");
    expect(formatThinkingDuration(38)).toBe("less than a second");
    expect(formatThinkingDuration(999)).toBe("less than a second");
  });

  it("rounds to whole seconds under a minute", () => {
    expect(formatThinkingDuration(1000)).toBe("1s");
    expect(formatThinkingDuration(6400)).toBe("6s");
    expect(formatThinkingDuration(59_400)).toBe("59s");
  });

  it("shows minutes and padded seconds from a minute", () => {
    expect(formatThinkingDuration(59_600)).toBe("1m 00s");
    expect(formatThinkingDuration(125_000)).toBe("2m 05s");
  });

  it("never prints a broken value", () => {
    expect(formatThinkingDuration(Number.NaN)).toBe("less than a second");
  });
});

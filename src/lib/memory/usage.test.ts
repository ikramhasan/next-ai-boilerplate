import { describe, expect, it } from "vitest";
import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRIES,
  MAX_MEMORY_ENTRY_CHARS,
  MAX_MEMORY_TOKENS,
} from "./limits";
import {
  memoryDraftLength,
  memoryDraftProblem,
  memoryFill,
  memoryFullReason,
  memoryUsageOf,
} from "./usage";

const EMPTY = { entries: 0, tokens: 0 };

describe("memoryFill", () => {
  it("is the fuller of the two caps, at most 1", () => {
    expect(memoryFill(EMPTY)).toBe(0);
    expect(memoryFill({ entries: MAX_MEMORY_ENTRIES / 2, tokens: 0 })).toBe(
      0.5,
    );
    expect(memoryFill({ entries: 1, tokens: MAX_MEMORY_TOKENS })).toBe(1);
    expect(memoryFill({ entries: 0, tokens: MAX_MEMORY_TOKENS * 2 })).toBe(1);
  });
});

describe("memoryUsageOf", () => {
  it("counts entries and sums their estimated tokens", () => {
    expect(memoryUsageOf([])).toEqual(EMPTY);
    expect(
      memoryUsageOf([{ content: "Works in Go." }, { content: "ঢাকা" }]),
    ).toEqual({
      entries: 2,
      tokens: estimateMemoryTokens("Works in Go.") + estimateMemoryTokens("ঢাকা"),
    });
  });
});

describe("memoryFullReason", () => {
  it("names the cap that is reached", () => {
    expect(memoryFullReason(EMPTY)).toBeNull();
    expect(memoryFullReason({ entries: MAX_MEMORY_ENTRIES, tokens: 0 })).toBe(
      "full-entries",
    );
    expect(memoryFullReason({ entries: 3, tokens: MAX_MEMORY_TOKENS })).toBe(
      "full-tokens",
    );
  });
});

describe("memoryDraftProblem", () => {
  it("refuses an empty draft, whitespace included", () => {
    expect(memoryDraftProblem(" \n\t ", EMPTY)).toBe("empty");
  });

  it("measures the normalized text in code points, as the store does", () => {
    const longest = "ক".repeat(MAX_MEMORY_ENTRY_CHARS);
    expect(memoryDraftProblem(longest, EMPTY)).toBeNull();
    expect(memoryDraftProblem(`${longest}ক`, EMPTY)).toBe("too-long");
    // Runs of whitespace collapse, so this is short once stored.
    const spaced = `a${" ".repeat(MAX_MEMORY_ENTRY_CHARS)}b`;
    expect(memoryDraftLength(spaced)).toBe(3);
    expect(memoryDraftProblem(spaced, EMPTY)).toBeNull();
    expect(memoryDraftLength("😀".repeat(3))).toBe(3);
  });

  it("refuses a new entry when the entries are full, not an edit", () => {
    const full = { entries: MAX_MEMORY_ENTRIES, tokens: 100 };
    expect(memoryDraftProblem("Works in Go.", full)).toBe("full-entries");
    expect(memoryDraftProblem("Works in Go.", full, { tokens: 4 })).toBeNull();
  });

  it("counts the space an edit frees", () => {
    const draft = "x".repeat(70);
    const tokens = estimateMemoryTokens(draft);
    const usage = { entries: 5, tokens: MAX_MEMORY_TOKENS - tokens + 1 };
    expect(memoryDraftProblem(draft, usage)).toBe("full-tokens");
    expect(memoryDraftProblem(draft, usage, { tokens: 1 })).toBeNull();
  });
});

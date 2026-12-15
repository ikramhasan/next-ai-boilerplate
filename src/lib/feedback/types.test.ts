import { describe, expect, it } from "vitest";
import { isRatableStatus, nextFeedbackValue, normalizeComment } from "./types";

describe("isRatableStatus", () => {
  it("accepts answers that finished with content", () => {
    expect(isRatableStatus("completed")).toBe(true);
    expect(isRatableStatus("stopped")).toBe(true);
  });

  it("refuses everything else", () => {
    for (const status of [
      "streaming",
      "failed",
      "refused",
      "awaiting-approval",
      "awaiting-input",
      undefined,
    ]) {
      expect(isRatableStatus(status)).toBe(false);
    }
  });
});

describe("normalizeComment", () => {
  it("trims, and makes an empty note no note", () => {
    expect(normalizeComment("  clear and short \n")).toBe("clear and short");
    expect(normalizeComment("   \n\t ")).toBeNull();
    expect(normalizeComment("")).toBeNull();
    expect(normalizeComment(null)).toBeNull();
    expect(normalizeComment(undefined)).toBeNull();
  });

  it("keeps the inside of the note as written", () => {
    expect(normalizeComment(" line one\n\nline two ")).toBe(
      "line one\n\nline two",
    );
  });
});

describe("nextFeedbackValue", () => {
  const liked = { rating: "up", comment: "Spot on" } as const;

  it("rates an answer without a rating, with no note", () => {
    expect(nextFeedbackValue(null, "down")).toEqual({
      rating: "down",
      comment: null,
    });
  });

  it("keeps the note when the same rating comes again", () => {
    expect(nextFeedbackValue(liked, "up")).toEqual(liked);
  });

  it("drops the note on a switch", () => {
    expect(nextFeedbackValue(liked, "down")).toEqual({
      rating: "down",
      comment: null,
    });
  });

  it("clears everything", () => {
    expect(nextFeedbackValue(liked, null)).toBeNull();
  });
});

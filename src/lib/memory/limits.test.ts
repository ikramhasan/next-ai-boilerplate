import { describe, expect, it } from "vitest";
import { estimateStoppedOutputTokens } from "@/lib/credits/math";
import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRY_CHARS,
  memoryContentLength,
  normalizeMemoryContent,
} from "./limits";

describe("estimateMemoryTokens", () => {
  it("counts ASCII at 3.5 characters a token, rounded up", () => {
    expect(estimateMemoryTokens("")).toBe(0);
    expect(estimateMemoryTokens("a")).toBe(1);
    expect(estimateMemoryTokens("abcdefg")).toBe(2);
    expect(estimateMemoryTokens("abcdefgh")).toBe(3);
    expect(estimateMemoryTokens("Prefers concise answers.")).toBe(7);
  });

  it("counts every other code point as a token (Bengali, emoji)", () => {
    // "আমি" is three code points.
    expect(estimateMemoryTokens("আমি")).toBe(3);
    expect(estimateMemoryTokens("আমি Go")).toBe(4);
    expect(estimateMemoryTokens("👋")).toBe(1);
  });

  it("weighs text exactly like a stopped answer's characters", () => {
    for (const text of ["Works in Go.", "আমি ঢাকায় থাকি।", "mixed ধরন 42"]) {
      expect(estimateMemoryTokens(text)).toBe(
        estimateStoppedOutputTokens({
          ascii: Array.from(text).filter((c) => (c.codePointAt(0) ?? 0) <= 0x7f)
            .length,
          other: Array.from(text).filter((c) => (c.codePointAt(0) ?? 0) > 0x7f)
            .length,
          streamedMs: 0,
          maxOutputTokens: 1_000_000,
        }),
      );
    }
  });
});

describe("normalizeMemoryContent", () => {
  it("trims and makes every run of whitespace one space", () => {
    expect(normalizeMemoryContent("  Works\n\nin\tGo.  ")).toBe("Works in Go.");
    expect(normalizeMemoryContent("a  b")).toBe("a b");
  });

  it("turns control characters into spaces", () => {
    expect(normalizeMemoryContent("a\u0000b\u0007\u001bc")).toBe("a b c");
    expect(normalizeMemoryContent("\u0000\n ")).toBe("");
  });

  it("keeps Bengali text, joiners included", () => {
    const text = "আমি র‍্যাব  চিনি";
    expect(normalizeMemoryContent(text)).toBe("আমি র‍্যাব চিনি");
  });
});

describe("memoryContentLength", () => {
  it("counts code points, like Postgres char_length", () => {
    expect(memoryContentLength("abc")).toBe(3);
    expect(memoryContentLength("আমি")).toBe(3);
    // One code point, two UTF-16 units.
    expect(memoryContentLength("👋")).toBe(1);
    expect("👋".length).toBe(2);
    expect(memoryContentLength("x".repeat(MAX_MEMORY_ENTRY_CHARS))).toBe(500);
  });
});

describe("invisible characters", () => {
  it("are left out of an entry, but not what Bengali and emoji need", () => {
    expect(normalizeMemoryContent("Likes tea.\u{e0041}\u{e0042}\u200b")).toBe(
      "Likes tea.",
    );
    expect(normalizeMemoryContent("a\u202eb\u{e0101}")).toBe("ab");
    expect(normalizeMemoryContent("ক্\u200dষ ❤\ufe0f")).toBe("ক্\u200dষ ❤\ufe0f");
  });
});

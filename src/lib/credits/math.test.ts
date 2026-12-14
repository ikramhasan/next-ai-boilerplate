import { describe, expect, it } from "vitest";
import {
  CREDIT_VALUE_NANO_USD,
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import {
  chargeMicros,
  countOutputChars,
  creditsToMicros,
  estimateStoppedOutputTokens,
  microsToCredits,
  type OutputChars,
  type StoppedOutput,
} from "./math";

const USD = 1_000_000_000;

describe("chargeMicros", () => {
  it("charges one credit per cent of marked-up cost", () => {
    // $1 of provider cost at 75% markup is $1.75 = 175 credits.
    expect(chargeMicros(USD, 7500)).toBe(175 * MICRO_CREDITS_PER_CREDIT);
    expect(chargeMicros(CREDIT_VALUE_NANO_USD, 0)).toBe(
      MICRO_CREDITS_PER_CREDIT,
    );
  });

  it("charges cost alone at markup 0", () => {
    // 10 nano-USD is one micro-credit.
    expect(chargeMicros(10, 0)).toBe(1);
    expect(chargeMicros(12_340, 0)).toBe(1234);
  });

  it("rounds up, never down", () => {
    expect(chargeMicros(1, 0)).toBe(1);
    expect(chargeMicros(11, 0)).toBe(2);
    // 1 nano-USD at 75%: 1.75 nUSD = 0.175 micro-credits, charged as 1.
    expect(chargeMicros(1, DEFAULT_CREDIT_MARKUP_BPS)).toBe(1);
    // 4 nUSD * 1.75 = 7 nUSD = 0.7 -> 1; 8 nUSD * 1.75 = 14 nUSD = 1.4 -> 2.
    expect(chargeMicros(4, 7500)).toBe(1);
    expect(chargeMicros(8, 7500)).toBe(2);
    // Exact multiples are not bumped.
    expect(chargeMicros(40, 7500)).toBe(7);
  });

  it("charges nothing for zero or less", () => {
    expect(chargeMicros(0, 7500)).toBe(0);
    expect(chargeMicros(-5, 7500)).toBe(0);
  });

  it("stays exact for large amounts", () => {
    // $9 million at the highest markup (1000%): beyond float precision of
    // the intermediate product, exact in BigInt.
    const basis = 9_000_000 * USD;
    expect(chargeMicros(basis, 100_000)).toBe(
      Number((BigInt(basis) * 110_000n) / 100_000n),
    );
    expect(chargeMicros(Number.MAX_SAFE_INTEGER, 0)).toBe(
      Math.ceil(Number.MAX_SAFE_INTEGER / 10),
    );
  });

  it("refuses fractions and negative markups", () => {
    expect(() => chargeMicros(1.5, 0)).toThrow(RangeError);
    expect(() => chargeMicros(10, 0.5)).toThrow(RangeError);
    expect(() => chargeMicros(10, -1)).toThrow(RangeError);
  });
});

describe("credit conversions", () => {
  it("converts between credits and micro-credits", () => {
    expect(creditsToMicros(500)).toBe(DEFAULT_SIGNUP_CREDIT_MICROS);
    expect(microsToCredits(DEFAULT_SIGNUP_CREDIT_MICROS)).toBe(500);
    expect(microsToCredits(1_500_000)).toBe(1.5);
    expect(creditsToMicros(0.0000014)).toBe(1);
    expect(microsToCredits(0)).toBe(0);
  });
});

const stopped = (facts: Partial<StoppedOutput> = {}): StoppedOutput => ({
  ascii: 0,
  other: 0,
  streamedMs: 0,
  maxOutputTokens: 32_000,
  ...facts,
});

describe("countOutputChars", () => {
  it("counts ASCII characters and other code points apart", () => {
    const chars: OutputChars = { ascii: 0, other: 0 };
    countOutputChars("Hello, world", chars);
    expect(chars).toEqual({ ascii: 12, other: 0 });
    // Three CJK characters, an accented letter and one emoji (a surrogate
    // pair, one code point).
    countOutputChars("日本語é😀", chars);
    expect(chars).toEqual({ ascii: 12, other: 5 });
  });
});

describe("estimateStoppedOutputTokens", () => {
  it("counts ASCII at 3.5 characters per token, rounded up", () => {
    expect(estimateStoppedOutputTokens(stopped())).toBe(0);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 1 }))).toBe(1);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 7 }))).toBe(2);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 8 }))).toBe(3);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 3500 }))).toBe(1000);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 3501 }))).toBe(1001);
  });

  it("counts each non-ASCII code point as a token", () => {
    expect(estimateStoppedOutputTokens(stopped({ other: 900 }))).toBe(900);
    expect(estimateStoppedOutputTokens(stopped({ ascii: 7, other: 3 }))).toBe(
      5,
    );
  });

  it("takes the time estimate when it is larger (summarised thinking)", () => {
    // 10 s at 60 tokens/s, against 35 characters (10 tokens).
    expect(
      estimateStoppedOutputTokens(stopped({ ascii: 35, streamedMs: 10_000 })),
    ).toBe(600);
    expect(estimateStoppedOutputTokens(stopped({ streamedMs: 1 }))).toBe(1);
    // The characters win when they are larger.
    expect(
      estimateStoppedOutputTokens(stopped({ ascii: 7000, streamedMs: 1000 })),
    ).toBe(2000);
  });

  it("never exceeds the call's max_tokens", () => {
    expect(
      estimateStoppedOutputTokens(
        stopped({ streamedMs: 3_600_000, maxOutputTokens: 400 }),
      ),
    ).toBe(400);
    expect(
      estimateStoppedOutputTokens(
        stopped({ other: 50_000, maxOutputTokens: 32_000 }),
      ),
    ).toBe(32_000);
  });

  it("treats nonsense as nothing streamed", () => {
    expect(
      estimateStoppedOutputTokens(
        stopped({ ascii: -3, other: Number.NaN, streamedMs: -50 }),
      ),
    ).toBe(0);
  });
});

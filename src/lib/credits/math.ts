// Relative, not `@/`: the memory schema reaches this file through
// `src/lib/memory/limits.ts`, and drizzle-kit loads schema files without
// tsconfig paths.
import {
  CREDIT_VALUE_NANO_USD,
  ESTIMATED_CHARS_PER_OUTPUT_TOKEN,
  ESTIMATED_OUTPUT_TOKENS_PER_SECOND,
  MICRO_CREDITS_PER_CREDIT,
} from "../ai/limits";

/*
 * Credit arithmetic. Pure and client-safe (no server imports): the UI can
 * format balances with it.
 *
 * Every stored amount is an integer number of micro-credits. A charge is
 * computed in BigInt from integer nano-USD and integer basis points and
 * rounded up once, so no float ever reaches a stored number.
 */

const BPS = 10_000n;
const NANO_USD_PER_MICRO_CREDIT =
  BigInt(CREDIT_VALUE_NANO_USD) / BigInt(MICRO_CREDITS_PER_CREDIT);

/**
 * Micro-credits charged for `basisNanoUsd` of provider cost at `markupBps`:
 * `ceil(basis * (10000 + markup) / 10000 / 10)`. Zero or less is free.
 */
export function chargeMicros(basisNanoUsd: number, markupBps: number): number {
  if (
    !(Number.isSafeInteger(basisNanoUsd) && Number.isSafeInteger(markupBps))
  ) {
    throw new RangeError("Charge inputs must be safe integers.");
  }
  if (markupBps < 0) {
    throw new RangeError("A markup cannot be negative.");
  }
  if (basisNanoUsd <= 0) {
    return 0;
  }
  const numerator = BigInt(basisNanoUsd) * (BPS + BigInt(markupBps));
  const denominator = BPS * NANO_USD_PER_MICRO_CREDIT;
  return Number((numerator + denominator - 1n) / denominator);
}

/** Micro-credits as credits, for display (may have a fraction). */
export function microsToCredits(micros: number): number {
  return micros / MICRO_CREDITS_PER_CREDIT;
}

/** Whole or fractional credits as integer micro-credits (rounded). */
export function creditsToMicros(credits: number): number {
  return Math.round(credits * MICRO_CREDITS_PER_CREDIT);
}

/** Streamed output characters, split for the character estimate. */
export interface OutputChars {
  /** ASCII characters (code points up to U+007F). */
  ascii: number;
  /** Every other code point (each counted as a whole token). */
  other: number;
}

/** `text`'s characters as `OutputChars`, added to `into` (mutated). */
export function countOutputChars(text: string, into: OutputChars): void {
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) <= 0x7f) {
      into.ascii += 1;
    } else {
      into.other += 1;
    }
  }
}

/** What a stopped call's output estimate is computed from. */
export interface StoppedOutput extends OutputChars {
  /**
   * Milliseconds from the response starting (`message_start`, else the
   * first output) to the cut, or for a call that timed out to the last
   * part it sent; 0 when it never started.
   */
  streamedMs: number;
  /** The call's `max_tokens`: the estimate never exceeds it. */
  maxOutputTokens: number;
}

const nonNegative = (value: number) =>
  Number.isSafeInteger(value) && value > 0 ? value : 0;

/**
 * Estimated tokens of text, from its characters:
 * `ceil(ascii / ESTIMATED_CHARS_PER_OUTPUT_TOKEN) + other` (a non-ASCII
 * code point, Bengali for one, is about a token). Integer maths.
 */
export function estimateCharTokens(chars: OutputChars): number {
  const ascii = nonNegative(chars.ascii);
  // ascii / 3.5 = ascii * 2 / 7, kept integral.
  const per = BigInt(Math.round(ESTIMATED_CHARS_PER_OUTPUT_TOKEN * 2));
  return (
    Number((BigInt(ascii) * 2n + per - 1n) / per) + nonNegative(chars.other)
  );
}

/**
 * Output tokens of a call cut off before the provider reported them: the
 * larger of
 * - characters: `ceil(ascii / ESTIMATED_CHARS_PER_OUTPUT_TOKEN) + other`
 *   (a non-ASCII code point is about a token), and
 * - time: `ceil(streamedMs × ESTIMATED_OUTPUT_TOKENS_PER_SECOND / 1000)`
 *   (thinking is billed in full but only summarised in the stream),
 * capped at `maxOutputTokens`. Integer maths; the same facts give the same
 * figure.
 */
export function estimateStoppedOutputTokens(output: StoppedOutput): number {
  const byChars = estimateCharTokens(output);
  const ms = BigInt(nonNegative(Math.round(output.streamedMs)));
  const byTime = Number(
    (ms * BigInt(ESTIMATED_OUTPUT_TOKENS_PER_SECOND) + 999n) / 1000n,
  );
  return Math.min(
    Math.max(byChars, byTime),
    nonNegative(output.maxOutputTokens),
  );
}

import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";

/*
 * Credit amounts as text. Pure and client-safe: fixed `en-US` formatting so
 * the server and every browser render the same string (no hydration drift).
 * The result is a number with no unit; callers add "credits".
 */

// Trailing zeros are dropped ("1", "3.5", "12").
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});
const twoDecimals = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

/** A true minus sign (U+2212), not a hyphen. */
const MINUS = "−";

/**
 * `micros` (integer micro-credits) as a credit figure: "1,250" from 100 up,
 * up to one decimal from 10 ("12.4", "12"), up to two under 10 ("3.25",
 * "3.5", "1"), "<0.01" for a non-zero amount that would round to zero, "0"
 * for zero. Negatives get a true minus sign ("−3.25").
 */
export function formatCredits(micros: number): string {
  if (!Number.isFinite(micros) || micros === 0) {
    return "0";
  }
  const sign = micros < 0 ? MINUS : "";
  const credits = Math.abs(micros) / MICRO_CREDITS_PER_CREDIT;
  if (credits < 0.01) {
    return `${sign}<0.01`;
  }
  return `${sign}${bandFormat(credits).format(credits)}`;
}

// Pick the band from the rounded value so 99.96 reads "100", not "100.0".
function bandFormat(credits: number): Intl.NumberFormat {
  if (Math.round(credits * 100) / 100 < 10) {
    return twoDecimals;
  }
  if (Math.round(credits * 10) / 10 < 100) {
    return oneDecimal;
  }
  return whole;
}

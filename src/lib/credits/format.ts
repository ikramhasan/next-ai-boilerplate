import { intlLocale, type Locale } from "@/i18n/config";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";

/*
 * Credit amounts as text. Pure and client-safe: formatted for the page's
 * locale (`intlLocale`: Bengali digits in `bn`), never the browser's, so
 * the server and every browser render the same string (no hydration
 * drift). The result is a number with no unit; callers add "credits"
 * through their messages (`{amount} credits`).
 */

type Bands = {
  whole: Intl.NumberFormat;
  one: Intl.NumberFormat;
  two: Intl.NumberFormat;
};

const bandsByLocale = new Map<Locale, Bands>();

// Trailing zeros are dropped ("1", "3.5", "12").
function bandsFor(locale: Locale): Bands {
  let bands = bandsByLocale.get(locale);
  if (!bands) {
    const tag = intlLocale(locale);
    bands = {
      whole: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
      one: new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }),
      two: new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }),
    };
    bandsByLocale.set(locale, bands);
  }
  return bands;
}

/** A true minus sign (U+2212), not a hyphen. */
const MINUS = "−";

/**
 * `micros` (integer micro-credits) as a credit figure: "1,250" from 100 up,
 * up to one decimal from 10 ("12.4", "12"), up to two under 10 ("3.25",
 * "3.5", "1"), "<0.01" for a non-zero amount that would round to zero, "0"
 * for zero. Negatives get a true minus sign ("−3.25").
 */
export function formatCredits(micros: number, locale: Locale): string {
  const bands = bandsFor(locale);
  if (!Number.isFinite(micros) || micros === 0) {
    return bands.whole.format(0);
  }
  const sign = micros < 0 ? MINUS : "";
  const credits = Math.abs(micros) / MICRO_CREDITS_PER_CREDIT;
  if (credits < 0.01) {
    return `${sign}<${bands.two.format(0.01)}`;
  }
  return `${sign}${bandFormat(bands, credits).format(credits)}`;
}

// Pick the band from the rounded value so 99.96 reads "100", not "100.0".
function bandFormat(bands: Bands, credits: number): Intl.NumberFormat {
  if (Math.round(credits * 100) / 100 < 10) {
    return bands.two;
  }
  if (Math.round(credits * 10) / 10 < 100) {
    return bands.one;
  }
  return bands.whole;
}

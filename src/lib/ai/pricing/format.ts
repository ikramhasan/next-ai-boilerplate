/*
 * Display helpers for costs (integer nano-dollars, see `cost.ts`) and token
 * counts. Safe in client components.
 */

export const NANO_USD_PER_USD = 1_000_000_000;

/** Below this, `formatCost` shows `<$0.000001` instead of more zeros. */
const SMALLEST_SHOWN_USD = 0.000_001;

/**
 * Format a cost in nano-dollars for people.
 *
 * - `0` -> `$0.00`
 * - a dollar or more -> two decimals: `$1,234.57`
 * - under a dollar -> two significant digits, at least two decimals:
 *   `$0.50`, `$0.013`, `$0.0042`, `$0.000013`
 * - under $0.000001 -> `<$0.000001`
 */
export function formatCost(nanoUsd: number, locale = "en-US"): string {
  if (!Number.isFinite(nanoUsd) || nanoUsd === 0) {
    return formatUsd(0, locale, 2);
  }
  const sign = nanoUsd < 0 ? "-" : "";
  const usd = Math.abs(nanoUsd) / NANO_USD_PER_USD;
  if (usd < SMALLEST_SHOWN_USD) {
    return `${sign}<${formatUsd(SMALLEST_SHOWN_USD, locale, 6)}`;
  }
  // Decimals needed for two significant digits, e.g. 0.0042 -> 4.
  const decimals = usd >= 1 ? 2 : Math.max(2, 1 - Math.floor(Math.log10(usd)));
  return `${sign}${formatUsd(usd, locale, decimals)}`;
}

function formatUsd(usd: number, locale: string, maxDecimals: number): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals,
  }).format(usd);
}

/** Compact token counts: `950`, `1.2K`, `12K`, `1.5M`. */
export function formatTokens(count: number, locale = "en-US"): string {
  if (!Number.isFinite(count)) {
    return "0";
  }
  return new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(count);
}

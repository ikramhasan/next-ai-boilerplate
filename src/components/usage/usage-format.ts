import { intlLocale, type Locale } from "@/i18n/config";
import { formatCost, NANO_USD_PER_USD } from "@/lib/ai/pricing/format";

/*
 * Number and date formatting for the usage page. Costs use `formatCost`
 * and compact token counts `formatTokens` (`@/lib/ai/pricing/format`);
 * these cover exact counts, shares and UTC dates. Everything is pinned to
 * the page's locale (`intlLocale`: Bengali digits in `bn`) and UTC, so the
 * server and the browser render the same text.
 */

const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(
  locale: Locale,
  name: string,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = `${locale}:${name}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale), options);
    formatters.set(key, format);
  }
  return format as Intl.NumberFormat;
}

function dateFormat(
  locale: Locale,
  name: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}:${name}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(intlLocale(locale), options);
    formatters.set(key, format);
  }
  return format as Intl.DateTimeFormat;
}

/** Exact count with separators: `1,234,567`. */
export function formatCount(count: number, locale: Locale): string {
  return numberFormat(locale, "integer", { maximumFractionDigits: 0 }).format(
    Number.isFinite(count) ? count : 0,
  );
}

/**
 * A share (0 to 1) as a whole percentage, never rounding a non-zero share
 * to 0% or a partial one to 100%: `<1%`, `42%`, `>99%`.
 */
export function formatShare(share: number, locale: Locale): string {
  const percent = numberFormat(locale, "percent", {
    style: "percent",
    maximumFractionDigits: 0,
  });
  if (!Number.isFinite(share) || share <= 0) {
    return percent.format(0);
  }
  if (share < 0.01) {
    return `<${percent.format(0.01)}`;
  }
  if (share > 0.99 && share < 1) {
    return `>${percent.format(0.99)}`;
  }
  return percent.format(Math.round(share * 100) / 100);
}

function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** `2026-12-14` → `Dec 14`. */
export function formatShortDay(day: string, locale: Locale): string {
  return dateFormat(locale, "shortDay", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(dayDate(day));
}

/** `2026-12-14` → `Mon, Dec 14, 2026`. */
export function formatLongDay(day: string, locale: Locale): string {
  return dateFormat(locale, "longDay", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(dayDate(day));
}

/**
 * A dollar axis tick: `$0`, `$0.05`, `$2.50`, `$600`, `$1,200`, `$12K`
 * (`usd` in dollars, not nano-dollars).
 */
export function formatCostTick(usd: number, locale: Locale): string {
  if (usd === 0 || usd >= 10) {
    return numberFormat(locale, usd >= 10_000 ? "usdCompact" : "usdWhole", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: usd >= 10_000 ? 1 : 0,
      ...(usd >= 10_000 ? { notation: "compact" as const } : {}),
    }).format(usd);
  }
  return formatCost(usd * NANO_USD_PER_USD, intlLocale(locale));
}

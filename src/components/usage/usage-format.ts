/*
 * Number and date formatting for the usage page. Costs use `formatCost`
 * and compact token counts `formatTokens` (`@/lib/ai/pricing/format`);
 * these cover exact counts, shares and UTC dates. Everything is pinned to
 * en-US and UTC so the server and the browser render the same text.
 */

const LOCALE = "en-US";

const integer = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

/** Exact count with separators: `1,234,567`. */
export function formatCount(count: number): string {
  return integer.format(Number.isFinite(count) ? count : 0);
}

/**
 * A share (0 to 1) as a whole percentage, never rounding a non-zero share
 * to 0% or a partial one to 100%: `<1%`, `42%`, `>99%`.
 */
export function formatShare(share: number): string {
  if (!Number.isFinite(share) || share <= 0) {
    return "0%";
  }
  if (share < 0.01) {
    return "<1%";
  }
  if (share > 0.99 && share < 1) {
    return ">99%";
  }
  return `${Math.round(share * 100)}%`;
}

const shortDay = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const longDay = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

/** `2026-12-14` → `Dec 14`. */
export function formatShortDay(day: string): string {
  return shortDay.format(dayDate(day));
}

/** `2026-12-14` → `Mon, Dec 14, 2026`. */
export function formatLongDay(day: string): string {
  return longDay.format(dayDate(day));
}

/** `1 call`, `3 calls`. */
export function plural(count: number, one: string, many: string): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

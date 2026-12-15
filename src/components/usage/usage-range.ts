import { utcDayStart } from "@/lib/ai/limits";

/*
 * The usage page's time ranges. A range is whole UTC days ending with
 * today (the same days the daily spend cap counts), so "7 days" is today
 * and the six before it. Kept in the URL as `?range=7d`. Labels come from
 * `usage.range` (`{days, plural, ...}`).
 */

export const USAGE_RANGES = [
  { value: "7d", days: 7 },
  { value: "30d", days: 30 },
  { value: "90d", days: 90 },
] as const;

export type UsageRange = (typeof USAGE_RANGES)[number]["value"];

export const DEFAULT_USAGE_RANGE: UsageRange = "30d";

const DAY_MS = 24 * 60 * 60 * 1000;

/** An untrusted `?range=` value (string, array or missing) to a range. */
export function parseUsageRange(value: unknown): UsageRange {
  const first = Array.isArray(value) ? value[0] : value;
  return (
    USAGE_RANGES.find((range) => range.value === first)?.value ??
    DEFAULT_USAGE_RANGE
  );
}

export function usageRangeDays(range: UsageRange): number {
  return USAGE_RANGES.find((entry) => entry.value === range)?.days ?? 30;
}

/** `[from, to)` for the range: whole UTC days, today included. */
export function usageRangeWindow(
  range: UsageRange,
  now = new Date(),
): { from: Date; to: Date } {
  const to = new Date(utcDayStart(now).getTime() + DAY_MS);
  return {
    from: new Date(to.getTime() - usageRangeDays(range) * DAY_MS),
    to,
  };
}

/** Every UTC day in `[from, to)` as `YYYY-MM-DD`, oldest first. */
export function daysBetween(from: Date, to: Date): string[] {
  const days: string[] = [];
  for (
    let time = utcDayStart(from).getTime();
    time < to.getTime();
    time += DAY_MS
  ) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

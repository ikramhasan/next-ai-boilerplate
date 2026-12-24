const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const UNITS = [
  ["years", 365 * DAY],
  ["months", 30 * DAY],
  ["weeks", 7 * DAY],
  ["days", DAY],
  ["hours", HOUR],
  ["minutes", MINUTE],
] as const;

/** The keys of `ui.messageTime`. */
export type TimeAgoUnit = "now" | (typeof UNITS)[number][0];

/**
 * How long before `now` something happened, in its largest whole unit. Under
 * a minute is `now`, and so is a time ahead of this device's clock (the
 * server's may run a little ahead of it).
 */
export function timeAgo(
  at: number,
  now: number,
): { unit: TimeAgoUnit; count: number } {
  const elapsed = now - at;
  for (const [unit, ms] of UNITS) {
    if (elapsed >= ms) {
      return { unit, count: Math.floor(elapsed / ms) };
    }
  }
  return { unit: "now", count: 0 };
}

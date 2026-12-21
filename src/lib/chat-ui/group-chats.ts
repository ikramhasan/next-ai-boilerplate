/*
 * Groups the conversation list by recency: pinned first, then today,
 * yesterday, the previous 7 days, the previous 30 days and older. Day
 * boundaries are computed in the user's time zone, which the server and
 * the browser both know (from the `tz` cookie), so the server-rendered
 * list and the hydrated one agree. Groups carry a key only; the list
 * names them in the page's language (`shell.list.groups.<key>`).
 */

export type ChatGroupKey =
  | "pinned"
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "older";

const ORDER: readonly ChatGroupKey[] = [
  "pinned",
  "today",
  "yesterday",
  "week",
  "month",
  "older",
];

const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    } catch {
      // An unknown zone (a tampered cookie): fall back to UTC.
      formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    }
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Days since 1970-01-01 of the calendar date `date` falls on in `timeZone`. */
export function calendarDay(date: Date, timeZone: string): number {
  const parts = formatterFor(timeZone).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return Math.floor(
    Date.UTC(get("year"), get("month") - 1, get("day")) / DAY_MS,
  );
}

/**
 * The calendar day of a stored timestamp, remembered: the list groups
 * every row on each change, and the same rows come back each time.
 */
const days = new Map<string, number>();
const MAX_REMEMBERED_DAYS = 10_000;

function dayOf(timestamp: string, timeZone: string): number {
  const key = `${timeZone}|${timestamp}`;
  let day = days.get(key);
  if (day === undefined) {
    day = calendarDay(new Date(timestamp), timeZone);
    if (days.size >= MAX_REMEMBERED_DAYS) {
      days.clear();
    }
    days.set(key, day);
  }
  return day;
}

function keyForAge(age: number): ChatGroupKey {
  if (age <= 0) {
    return "today";
  }
  if (age === 1) {
    return "yesterday";
  }
  if (age <= 7) {
    return "week";
  }
  if (age <= 30) {
    return "month";
  }
  return "older";
}

export function groupKeyOf(
  item: { pinned: boolean; lastMessageAt: string },
  now: Date,
  timeZone: string,
): ChatGroupKey {
  if (item.pinned) {
    return "pinned";
  }
  return keyForAge(
    calendarDay(now, timeZone) - dayOf(item.lastMessageAt, timeZone),
  );
}

export interface ChatGroup<T> {
  key: ChatGroupKey;
  items: T[];
}

/** Items in their groups, keeping the incoming order inside each group. */
export function groupChats<
  T extends { pinned: boolean; lastMessageAt: string },
>(items: readonly T[], now: Date, timeZone: string): ChatGroup<T>[] {
  const buckets = new Map<ChatGroupKey, T[]>();
  const today = calendarDay(now, timeZone);
  for (const item of items) {
    const key = item.pinned
      ? "pinned"
      : keyForAge(today - dayOf(item.lastMessageAt, timeZone));
    const bucket = buckets.get(key) ?? [];
    bucket.push(item);
    buckets.set(key, bucket);
  }
  return ORDER.flatMap((key) => {
    const bucket = buckets.get(key);
    return bucket ? [{ key, items: bucket }] : [];
  });
}

/** A time zone name the browser reports, or UTC. */
export function isTimeZone(value: string | undefined): value is string {
  if (!value || value.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

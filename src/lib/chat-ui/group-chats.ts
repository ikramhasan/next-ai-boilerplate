/*
 * Groups the conversation list by recency: pinned first, then today,
 * yesterday, the previous 7 days, the previous 30 days and older. Day
 * boundaries are computed in the user's time zone, which the server and
 * the browser both know (from the `tz` cookie), so the server-rendered
 * list and the hydrated one agree.
 */

export type ChatGroupKey =
  | "pinned"
  | "today"
  | "yesterday"
  | "week"
  | "month"
  | "older";

const CHAT_GROUP_LABELS: Record<ChatGroupKey, string> = {
  pinned: "Pinned",
  today: "Today",
  yesterday: "Yesterday",
  week: "Previous 7 days",
  month: "Previous 30 days",
  older: "Older",
};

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

export function groupKeyOf(
  item: { pinned: boolean; lastMessageAt: string },
  now: Date,
  timeZone: string,
): ChatGroupKey {
  if (item.pinned) {
    return "pinned";
  }
  const age =
    calendarDay(now, timeZone) -
    calendarDay(new Date(item.lastMessageAt), timeZone);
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

export interface ChatGroup<T> {
  key: ChatGroupKey;
  label: string;
  items: T[];
}

/** Items in their groups, keeping the incoming order inside each group. */
export function groupChats<
  T extends { pinned: boolean; lastMessageAt: string },
>(items: readonly T[], now: Date, timeZone: string): ChatGroup<T>[] {
  const buckets = new Map<ChatGroupKey, T[]>();
  for (const item of items) {
    const key = groupKeyOf(item, now, timeZone);
    const bucket = buckets.get(key) ?? [];
    bucket.push(item);
    buckets.set(key, bucket);
  }
  return ORDER.flatMap((key) => {
    const bucket = buckets.get(key);
    return bucket
      ? [{ key, label: CHAT_GROUP_LABELS[key], items: bucket }]
      : [];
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

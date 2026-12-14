/*
 * Formatting for the admin pages: dates, relative times, durations,
 * deltas, initials and user agents. Pure and pinned to en-US and UTC, so
 * the server and the browser render the same text (the usage page does
 * the same, see `usage-format.ts`). Relative times take `now` explicitly:
 * client components get it from the server render.
 */

const LOCALE = "en-US";

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

const date = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

/** `Dec 14, 2026, 17:40 UTC`. */
export function formatDateTime(value: Date | string | number): string {
  return `${dateTime.format(toDate(value))} UTC`;
}

/** `Dec 14, 2026` (the UTC day). */
export function formatDate(value: Date | string | number): string {
  return date.format(toDate(value));
}

/** A `YYYY-MM-DD` day as `Dec 14, 2026`. */
export function formatDayParam(day: string): string {
  return date.format(new Date(`${day}T00:00:00Z`));
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/**
 * How long ago (or until) `value` is from `now`: `just now`, `5 minutes
 * ago`, `yesterday`, `in 3 days`, `2 months ago`.
 */
export function formatRelative(
  value: Date | string | number,
  now: Date | number,
): string {
  const diff = toDate(value).getTime() - toDate(now).getTime();
  const abs = Math.abs(diff);
  if (abs < 60 * 1000) {
    return "just now";
  }
  for (const [unit, ms] of UNITS) {
    if (abs >= ms) {
      return relative.format(Math.trunc(diff / ms), unit);
    }
  }
  return "just now";
}

/** `850 ms`, `4.2 s`, `3 min 5 s`, `1 h 2 min`. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return "—";
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = Math.round(seconds - minutes * 60);
    return rest > 0 ? `${minutes} min ${rest} s` : `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes - hours * 60;
  return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
}

const percent = new Intl.NumberFormat(LOCALE, {
  style: "percent",
  maximumFractionDigits: 1,
});

/** A share 0..1 as `12.5%`; null as `—`. */
export function formatPercent(share: number | null): string {
  return share === null || !Number.isFinite(share)
    ? "—"
    : percent.format(share);
}

export type DeltaTone = "up" | "down" | "flat" | "new";

/**
 * A figure against the previous period: the change as a percentage
 * (`+12%`, `−8%`), as a multiple from ten times on (`12×`), `New` when
 * there was nothing before, `0%` unchanged.
 */
export function formatDelta(
  current: number,
  previous: number,
): { label: string; tone: DeltaTone } {
  if (current === previous) {
    return { label: "0%", tone: "flat" };
  }
  if (previous === 0) {
    return { label: "New", tone: "new" };
  }
  const change = (current - previous) / previous;
  if (current >= previous * 10) {
    // Past +900% a percentage stops reading; say how many times as many.
    const times = Math.floor(current / previous);
    return { label: `${times >= 1000 ? ">999" : times}×`, tone: "up" };
  }
  const rounded = Math.round(Math.abs(change) * 100);
  let shown = String(rounded);
  if (rounded === 0) {
    shown = "<1";
  }
  return {
    label: `${change > 0 ? "+" : "−"}${shown}%`,
    tone: change > 0 ? "up" : "down",
  };
}

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "phd", "md"]);

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(LOCALE, { granularity: "grapheme" })
    : null;

function firstGrapheme(word: string): string {
  if (segmenter) {
    for (const { segment } of segmenter.segment(word)) {
      return segment;
    }
    return "";
  }
  return Array.from(word)[0] ?? "";
}

/**
 * Two initials from a display name, grapheme-safe (emoji and accents stay
 * whole), first and last word, skipping suffixes like `Jr` or `III`. Falls
 * back to the email's first character, then `?`.
 */
export function initialsOf(name: string, email = ""): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(
      (word) =>
        word.length > 0 &&
        !SUFFIXES.has(word.toLowerCase().replace(/[.,]/g, "")) &&
        /\p{L}|\p{Extended_Pictographic}/u.test(word),
    );
  const first = words[0];
  const last = words.length > 1 ? words.at(-1) : undefined;
  const initials = [first, last]
    .filter((word): word is string => word !== undefined)
    .map((word) => firstGrapheme(word).toLocaleUpperCase(LOCALE))
    .join("");
  return initials || firstGrapheme(email).toLocaleUpperCase(LOCALE) || "?";
}

/**
 * A user agent in a few words: `Chrome on macOS`, `Safari on iPhone`,
 * `curl`. Unknown agents come back shortened; the full string goes in a
 * tooltip.
 */
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

function firstMatch(agent: string, table: [RegExp, string][]): string | null {
  return table.find(([pattern]) => pattern.test(agent))?.[1] ?? null;
}

/**
 * A user agent in a few words: `Chrome on macOS`, `Safari on iPhone`,
 * `curl`. Unknown agents come back shortened; the full string goes in a
 * tooltip.
 */
export function describeUserAgent(agent: string | null | undefined): string {
  if (!agent) {
    return "Unknown device";
  }
  const browser = firstMatch(agent, BROWSERS);
  const os = firstMatch(agent, SYSTEMS);
  if (browser && os) {
    return `${browser} on ${os}`;
  }
  const either = browser ?? os;
  if (either) {
    return either;
  }
  const product = agent.split(/[\s/]/)[0] ?? agent;
  return product.length > 32 ? `${product.slice(0, 31)}…` : product;
}

/** A markup in basis points as a percentage: 7500 → `75%`, 1250 → `12.5%`. */
export function formatMarkup(bps: number): string {
  return `${(bps / 100).toLocaleString(LOCALE, { maximumFractionDigits: 2 })}%`;
}

import type { useTranslations } from "next-intl";
import { intlLocale, type Locale } from "@/i18n/config";

/*
 * Formatting for the admin pages: dates, relative times, durations,
 * deltas, initials and user agents. Pure and pinned to the page's locale
 * (`intlLocale`: Bengali digits in `bn`) and UTC, so the server and the
 * browser render the same text (the usage page does the same, see
 * `usage-format.ts`). Relative times take `now` explicitly: client
 * components get it from the server render. The few words these need
 * come from `admin.format` (`t`); components get everything bound to
 * their locale from `useAdminFormat`.
 */

/** The `admin.format` messages. */
export type AdminFormatT = ReturnType<typeof useTranslations<"admin.format">>;

const cache = new Map<
  string,
  Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat
>();

function cached<
  T extends Intl.DateTimeFormat | Intl.NumberFormat | Intl.RelativeTimeFormat,
>(key: string, create: () => T): T {
  let format = cache.get(key);
  if (!format) {
    format = create();
    cache.set(key, format);
  }
  return format as T;
}

function dateTimeFormat(locale: Locale) {
  return cached(
    `dateTime:${locale}`,
    () =>
      new Intl.DateTimeFormat(intlLocale(locale), {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "UTC",
      }),
  );
}

function dateFormat(locale: Locale) {
  return cached(
    `date:${locale}`,
    () =>
      new Intl.DateTimeFormat(intlLocale(locale), {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }),
  );
}

function decimalFormat(locale: Locale, fractionDigits: 0 | 1) {
  return cached(
    `decimal${fractionDigits}:${locale}`,
    () =>
      new Intl.NumberFormat(intlLocale(locale), {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      }),
  );
}

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

/** `Dec 14, 2026, 17:40 UTC`. */
export function formatDateTime(
  value: Date | string | number,
  locale: Locale,
  t: AdminFormatT,
): string {
  return t("dateTimeUtc", {
    dateTime: dateTimeFormat(locale).format(toDate(value)),
  });
}

/** `Dec 14, 2026` (the UTC day). */
export function formatDate(
  value: Date | string | number,
  locale: Locale,
): string {
  return dateFormat(locale).format(toDate(value));
}

/** A `YYYY-MM-DD` day as `Dec 14, 2026`. */
export function formatDayParam(day: string, locale: Locale): string {
  return dateFormat(locale).format(new Date(`${day}T00:00:00Z`));
}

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
  locale: Locale,
  t: AdminFormatT,
): string {
  const diff = toDate(value).getTime() - toDate(now).getTime();
  const abs = Math.abs(diff);
  if (abs < 60 * 1000) {
    return t("justNow");
  }
  const relative = cached(
    `relative:${locale}`,
    () => new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: "auto" }),
  );
  for (const [unit, ms] of UNITS) {
    if (abs >= ms) {
      return relative.format(Math.trunc(diff / ms), unit);
    }
  }
  return t("justNow");
}

/** `850 ms`, `4.2 s`, `3 min 5 s`, `1 h 2 min`. */
export function formatDuration(
  ms: number | null | undefined,
  locale: Locale,
  t: AdminFormatT,
): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return "—";
  }
  const whole = (value: number) => decimalFormat(locale, 0).format(value);
  if (ms < 1000) {
    return t("durationMs", { ms: whole(Math.round(ms)) });
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return t("durationS", {
      s:
        seconds < 10
          ? decimalFormat(locale, 1).format(seconds)
          : whole(Math.round(seconds)),
    });
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = Math.round(seconds - minutes * 60);
    return rest > 0
      ? t("durationMinS", { min: whole(minutes), s: whole(rest) })
      : t("durationMin", { min: whole(minutes) });
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes - hours * 60;
  return rest > 0
    ? t("durationHMin", { h: whole(hours), min: whole(rest) })
    : t("durationH", { h: whole(hours) });
}

function percentFormat(locale: Locale, maximumFractionDigits: number) {
  return cached(
    `percent${maximumFractionDigits}:${locale}`,
    () =>
      new Intl.NumberFormat(intlLocale(locale), {
        style: "percent",
        maximumFractionDigits,
      }),
  );
}

/** A share 0..1 as `12.5%`; null as `—`. */
export function formatPercent(share: number | null, locale: Locale): string {
  return share === null || !Number.isFinite(share)
    ? "—"
    : percentFormat(locale, 1).format(share);
}

export type DeltaTone = "up" | "down" | "flat" | "new";

export interface Delta {
  /** What the badge shows: `+12%`, `−8%`, `12×`, `>999×`, `New`, `0%`. */
  label: string;
  tone: DeltaTone;
  /** For `up`/`down` as a percentage: the change without its sign. */
  amount?: string;
  /** From ten times on: how many times as many (formatted). */
  times?: string;
  /** `times` is a floor: more than 999 times. */
  capped?: boolean;
}

/**
 * A figure against the previous period: the change as a percentage
 * (`+12%`, `−8%`), as a multiple from ten times on (`12×`), `New` when
 * there was nothing before, `0%` unchanged.
 */
export function formatDelta(
  current: number,
  previous: number,
  locale: Locale,
  t: AdminFormatT,
): Delta {
  const percent = percentFormat(locale, 0);
  if (current === previous) {
    return { label: percent.format(0), tone: "flat" };
  }
  if (previous === 0) {
    return { label: t("deltaNew"), tone: "new" };
  }
  const change = (current - previous) / previous;
  if (current >= previous * 10) {
    // Past +900% a percentage stops reading; say how many times as many.
    const floor = Math.floor(current / previous);
    const capped = floor >= 1000;
    const times = decimalFormat(locale, 0).format(capped ? 999 : floor);
    return {
      label: `${capped ? ">" : ""}${times}×`,
      tone: "up",
      times,
      capped,
    };
  }
  const rounded = Math.round(Math.abs(change) * 100);
  const amount =
    rounded === 0 ? `<${percent.format(0.01)}` : percent.format(rounded / 100);
  return {
    label: `${change > 0 ? "+" : "−"}${amount}`,
    tone: change > 0 ? "up" : "down",
    amount,
  };
}

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "phd", "md"]);

// Case mapping and grapheme breaks are the same in every app language;
// pinned so the server and the browser agree.
const CASE_LOCALE = "en-US";

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(CASE_LOCALE, { granularity: "grapheme" })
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
    .map((word) => firstGrapheme(word).toLocaleUpperCase(CASE_LOCALE))
    .join("");
  return initials || firstGrapheme(email).toLocaleUpperCase(CASE_LOCALE) || "?";
}

// Product names: never translated.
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
export function describeUserAgent(
  agent: string | null | undefined,
  t: AdminFormatT,
): string {
  if (!agent) {
    return t("unknownDevice");
  }
  const browser = firstMatch(agent, BROWSERS);
  const os = firstMatch(agent, SYSTEMS);
  if (browser && os) {
    return t("browserOn", { browser, os });
  }
  const either = browser ?? os;
  if (either) {
    return either;
  }
  const product = agent.split(/[\s/]/)[0] ?? agent;
  return product.length > 32 ? `${product.slice(0, 31)}…` : product;
}

/** A markup in basis points as a percentage: 7500 → `75%`, 1250 → `12.5%`. */
export function formatMarkup(bps: number, locale: Locale): string {
  return percentFormat(locale, 2).format(bps / 10_000);
}

/**
 * A number typed into an admin field, with Bengali digits (০–৯) read as
 * ASCII ones: messages show numbers in the page's digits, so people may
 * type them that way.
 */
export function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) =>
    String(digit.charCodeAt(0) - "০".charCodeAt(0)),
  );
}

function moneyFormat(locale: Locale, cents: boolean) {
  return cached(
    `money${cents ? "Cents" : "Whole"}:${locale}`,
    () =>
      new Intl.NumberFormat(intlLocale(locale), {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: cents ? 2 : 0,
        maximumFractionDigits: cents ? 2 : 0,
      }),
  );
}

/**
 * US cents as money: whole dollars from $1,000 on or when there are no
 * cents (`$12,345`, `$20`), else to the cent (`$16.67`). Revenue figures
 * are list prices: cents only matter on small amounts.
 */
export function formatMoney(cents: number, locale: Locale): string {
  const value = Number.isFinite(cents) ? cents : 0;
  const whole = Math.abs(value) >= 100_000 || value % 100 === 0;
  return moneyFormat(locale, !whole).format(
    whole ? Math.round(value / 100) : value / 100,
  );
}

/** A `YYYY-MM` month as `Jul 2031`, or `Jul` when `short`. */
export function formatMonth(
  month: string,
  locale: Locale,
  short = false,
): string {
  return cached(
    `month${short ? "Short" : "Long"}:${locale}`,
    () =>
      new Intl.DateTimeFormat(intlLocale(locale), {
        month: "short",
        ...(short ? {} : { year: "numeric" }),
        timeZone: "UTC",
      }),
  ).format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * Money for a headline figure: as `formatMoney`, but compact from
 * $100,000 on (`$1.7M`, `-$113.5K`), so a large number fits a card.
 */
export function formatMoneyShort(cents: number, locale: Locale): string {
  if (!Number.isFinite(cents) || Math.abs(cents) < 10_000_000) {
    return formatMoney(cents, locale);
  }
  return cached(
    `moneyShort:${locale}`,
    () =>
      new Intl.NumberFormat(intlLocale(locale), {
        style: "currency",
        currency: "USD",
        notation: "compact",
        maximumFractionDigits: 1,
      }),
  ).format(cents / 100);
}

/** Two `YYYY-MM-DD` UTC days as one range: `Jan 1 – Mar 31, 2026`. */
export function formatDayRange(
  first: string,
  last: string,
  locale: Locale,
): string {
  const format = dateFormat(locale);
  const from = new Date(`${first}T00:00:00Z`);
  if (first === last) {
    return format.format(from);
  }
  return format.formatRange(from, new Date(`${last}T00:00:00Z`));
}

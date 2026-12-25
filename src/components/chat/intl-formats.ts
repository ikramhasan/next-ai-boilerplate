import { intlLocale, type Locale } from "@/i18n/config";

/*
 * Intl formatters for the tool rows' sentences, made once per locale and
 * options. Making one costs far more than formatting with it, and a row
 * words its call on every render: the profile of an answer streaming into
 * a long chat showed about 50 ms a second in new formatters.
 */

/** Distinct formatters kept (time zones are the only open-ended part). */
const MAX_FORMATS = 200;

const formats = new Map<
  string,
  Intl.DateTimeFormat | Intl.ListFormat | Intl.NumberFormat
>();

function cached<
  T extends Intl.DateTimeFormat | Intl.ListFormat | Intl.NumberFormat,
>(key: string, create: () => T): T {
  const found = formats.get(key);
  if (found) {
    return found as T;
  }
  // Throws (an unknown time zone) without keeping anything.
  const format = create();
  if (formats.size >= MAX_FORMATS) {
    formats.clear();
  }
  formats.set(key, format);
  return format;
}

/** "09:30": 24-hour hours and minutes in `timeZone`. */
export function clockFormat(
  locale: Locale,
  timeZone: string,
): Intl.DateTimeFormat {
  return cached(
    `clock:${locale}:${timeZone}`,
    () =>
      new Intl.DateTimeFormat(intlLocale(locale), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone,
      }),
  );
}

export function listFormat(
  locale: Locale,
  options: { type: "conjunction" } | { type: "unit"; style: "short" },
): Intl.ListFormat {
  return cached(
    `list:${locale}:${options.type}`,
    () => new Intl.ListFormat(intlLocale(locale), options),
  );
}

export function numberFormat(locale: Locale): Intl.NumberFormat {
  return cached(
    `number:${locale}`,
    () => new Intl.NumberFormat(intlLocale(locale)),
  );
}

export function percentFormat(locale: Locale): Intl.NumberFormat {
  return cached(
    `percent:${locale}`,
    () => new Intl.NumberFormat(intlLocale(locale), { style: "percent" }),
  );
}

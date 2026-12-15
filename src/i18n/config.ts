/*
 * The app's languages. Pure and client-safe.
 *
 * URLs never carry the language: every page lives under `app/[locale]/`
 * (one prerendered static shell per language), and `src/proxy.ts` rewrites
 * each request to its locale internally. The choice is remembered in the
 * `LOCALE_COOKIE` for everyone and in `user.locale` for an account (it
 * follows the user to a new device on sign-in). With neither, the
 * browser's `Accept-Language` decides. See docs/architecture.md, "Languages".
 *
 * To add a language: add it here, add its message files under
 * `src/i18n/messages/<locale>/` (the parity test lists what is missing),
 * and its name in `LOCALE_NAMES`.
 */

export const LOCALES = ["en", "bn"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Holds the visitor's explicit choice only; never set from a guess. */
export const LOCALE_COOKIE = "app_locale";

/** One year, renewed every time the visitor chooses. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Each language's name in itself: never translated. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  bn: "বাংলা",
};

/**
 * The tag `Intl` formatters get. `bn-BD` writes Bengali digits (১২৩) and
 * groups thousands the Bangladeshi way; `en-US` matches what the app showed
 * before it had languages.
 */
const INTL_LOCALES: Record<Locale, string> = {
  en: "en-US",
  bn: "bn-BD",
};

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (LOCALES as readonly string[]).includes(value)
  );
}

/** The `Intl` tag for a locale (see `INTL_LOCALES`). */
export function intlLocale(locale: Locale): string {
  return INTL_LOCALES[locale];
}

/**
 * The best of our locales for an `Accept-Language` header
 * (`bn-BD,bn;q=0.9,en;q=0.8`), by quality, matching on the language part
 * (`bn-IN` is `bn`). The default when nothing matches or the header is
 * missing or malformed.
 */
export function negotiateLocale(header: string | null | undefined): Locale {
  if (!header) {
    return DEFAULT_LOCALE;
  }
  const ranked = header
    .split(",")
    .slice(0, 32)
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params
        .map((param) => param.trim())
        .find((param) => param.startsWith("q="));
      const quality = q ? Number(q.slice(2)) : 1;
      return {
        language: tag.trim().toLowerCase().split("-")[0] ?? "",
        quality: Number.isFinite(quality) ? quality : 0,
        index,
      };
    })
    .filter((entry) => entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  for (const { language } of ranked) {
    if (isLocale(language)) {
      return language;
    }
  }
  return DEFAULT_LOCALE;
}

/**
 * The language of the person who sent a request: their saved choice (the
 * cookie), else what their browser asks for.
 */
export function localeOfRequest(requestHeaders: Headers): Locale {
  const fromCookie = readLocaleCookie(requestHeaders.get("cookie"));
  return fromCookie ?? negotiateLocale(requestHeaders.get("accept-language"));
}

/** The locale in a `Cookie` header, if it holds a valid one. */
export function readLocaleCookie(header: string | null): Locale | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === LOCALE_COOKIE) {
      const locale = value.join("=");
      return isLocale(locale) ? locale : null;
    }
  }
  return null;
}

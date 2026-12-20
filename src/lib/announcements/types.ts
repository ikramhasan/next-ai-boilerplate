import { DEFAULT_LOCALE, LOCALES, type Locale } from "../../i18n/config";

/*
 * Announcements (AGENTS.md "Announcements"). Pure and client-safe: the
 * schema, the store, the admin form and the banner share these.
 *
 * An announcement is one line an admin shows every signed-in user at the
 * top of the app, written per language (the default language required),
 * with an optional link. Relative imports: drizzle-kit loads the schema
 * (which imports this file) without tsconfig paths.
 */

export const ANNOUNCEMENT_TONES = ["info", "warning"] as const;

export type AnnouncementTone = (typeof ANNOUNCEMENT_TONES)[number];

/** Characters per language: one line on a desktop, a few on a phone. */
export const MAX_ANNOUNCEMENT_CHARS = 200;

export const MAX_ANNOUNCEMENT_LINK_CHARS = 2000;

/**
 * The text per language. The default language's is always present (the
 * admin action requires it); the type cannot say so, as `DEFAULT_LOCALE`
 * is typed `Locale`.
 */
export type AnnouncementMessages = Partial<Record<Locale, string>>;

/** What a user's banner gets: one language, already chosen. */
export interface AnnouncementView {
  id: string;
  text: string;
  linkUrl: string | null;
  tone: AnnouncementTone;
}

/** The viewer's language, else the default language's text. */
export function announcementText(
  messages: AnnouncementMessages,
  locale: string,
): string {
  const own = (LOCALES as readonly string[]).includes(locale)
    ? messages[locale as Locale]
    : undefined;
  return own?.trim() ? own : (messages[DEFAULT_LOCALE] ?? "");
}

/**
 * The link as it will be stored, or null when it is not allowed: an
 * `https:` address without credentials, or a path on this site (`/x`,
 * never `//host` or `/\host`, which browsers read as another host).
 * Anything else (another scheme, `javascript:`, a bare host) is refused,
 * so a stolen admin session cannot put a script link in front of everyone.
 */
export function normalizeAnnouncementLink(value: string): string | null {
  const link = value.trim();
  if (link === "" || link.length > MAX_ANNOUNCEMENT_LINK_CHARS) {
    return null;
  }
  if (link.startsWith("/")) {
    return /^\/(?![/\\])[^\s\\\p{Cc}]*$/u.test(link) ? link : null;
  }
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    return null;
  }
  // Parsing can lengthen it (percent-encoding, punycode).
  return url.href.length <= MAX_ANNOUNCEMENT_LINK_CHARS ? url.href : null;
}

/**
 * The text as one line: line breaks and runs of whitespace become one
 * space; control characters and bidirectional overrides (which could make
 * the line read differently from what was typed) are dropped.
 */
export function cleanAnnouncementText(value: string): string {
  return value
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\p{Cc}/gu, "")
    .trim();
}

/** A path on this site (opened in the app) rather than another site. */
export function isInternalLink(link: string): boolean {
  return link.startsWith("/");
}

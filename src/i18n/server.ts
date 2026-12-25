import "server-only";
import { cookies, headers } from "next/headers";
import {
  createTranslator,
  type NamespaceKeys,
  type NestedKeyOf,
} from "next-intl";
import {
  isLocale,
  LOCALE_COOKIE,
  type Locale,
  negotiateLocale,
} from "./config";
import type { MessageKey } from "./keys";
import { MESSAGES, type Messages } from "./messages";

/*
 * Translation outside a page render: server actions, route handlers, auth
 * callbacks and emails. These have no `[locale]` root parameter, so the
 * locale is passed in: the request's (`getRequestLocale`) for an answer to
 * the person who sent it, the account's (`localeForUser`) for an email.
 */

/** A translator for one namespace in one language, like `useTranslations`. */
export function getServerTranslator<
  Namespace extends NamespaceKeys<Messages, NestedKeyOf<Messages>>,
>(locale: Locale, namespace: Namespace) {
  return createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace,
  });
}

/**
 * One message by its full key, in `locale`, or null when `key` is not a
 * message (text that was never meant to be shown: a library's own error).
 */
export function translateKey(
  locale: Locale,
  key: string,
  values?: Record<string, string | number>,
): string | null {
  const t = createTranslator({ locale, messages: MESSAGES[locale] });
  return t.has(key as MessageKey)
    ? (t as (key: string, values?: Record<string, string | number>) => string)(
        key,
        values,
      )
    : null;
}

/** `localeOfRequest` for the current server action or route handler. */
export async function getRequestLocale(): Promise<Locale> {
  const jar = await cookies();
  const saved = jar.get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) {
    return saved;
  }
  return negotiateLocale((await headers()).get("accept-language"));
}

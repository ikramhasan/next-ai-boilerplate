import { locale as rootLocale } from "next/root-params";
import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";
import { MESSAGES } from "./messages";

/*
 * next-intl's per-request configuration (wired up by its plugin in
 * next.config.ts). In pages and layouts the locale is the `[locale]` root
 * parameter: known while a page prerenders, so every language has its own
 * static shell. Server actions and route handlers have no root parameter:
 * there, translate with `getServerTranslator(locale, …)` (`server.ts`) and
 * the locale from `getRequestLocale()`, never with `getTranslations()`
 * without a locale.
 */
export default getRequestConfig(async ({ locale: requested }) => {
  const locale: Locale = isLocale(requested)
    ? requested
    : await currentPageLocale();
  return {
    locale,
    messages: MESSAGES[locale],
    // Dates in messages are formatted in UTC unless a caller passes the
    // viewer's zone; the browser and the server then agree.
    timeZone: "UTC",
  };
});

async function currentPageLocale(): Promise<Locale> {
  const value = await rootLocale();
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

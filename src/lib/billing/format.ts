import { intlLocale, type Locale } from "@/i18n/config";
import { PLAN_CURRENCY } from "./plans";

/*
 * A plan's price as the billing page shows it. Client-safe. Plan prices
 * are the one place a user sees money (what they pay); what the app
 * spends on their behalf stays in credits (AGENTS.md "Credits").
 */

const formatters = new Map<string, Intl.NumberFormat>();

/** `2000` → "$20", `1999` → "$19.99", in the locale's digits. */
export function formatPrice(cents: number, locale: Locale): string {
  const whole = cents % 100 === 0;
  const key = `${locale}:${whole}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(intlLocale(locale), {
      style: "currency",
      currency: PLAN_CURRENCY,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(cents / 100);
}

import { useLocale, useTranslations } from "next-intl";
import {
  formatCostTick,
  formatCount,
  formatShare,
} from "@/components/usage/usage-format";
import { intlLocale } from "@/i18n/config";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatCredits } from "@/lib/credits/format";
import {
  describeUserAgent,
  formatDate,
  formatDateTime,
  formatDayParam,
  formatDayRange,
  formatDelta,
  formatDuration,
  formatMarkup,
  formatMoney,
  formatMoneyShort,
  formatMonth,
  formatPercent,
  formatRelative,
} from "./admin-format";

/**
 * Every admin formatter bound to the page's locale. A hook (it reads the
 * locale and the `admin.format` messages), so it works in client
 * components and in server components that are not async.
 */
export function useAdminFormat() {
  const locale = useLocale();
  const t = useTranslations("admin.format");
  const tag = intlLocale(locale);
  return {
    locale,
    dateTime: (value: Date | string | number) =>
      formatDateTime(value, locale, t),
    date: (value: Date | string | number) => formatDate(value, locale),
    dayParam: (day: string) => formatDayParam(day, locale),
    dayRange: (first: string, last: string) =>
      formatDayRange(first, last, locale),
    relative: (value: Date | string | number, now: Date | number) =>
      formatRelative(value, now, locale, t),
    duration: (ms: number | null | undefined) => formatDuration(ms, locale, t),
    percent: (share: number | null) => formatPercent(share, locale),
    delta: (current: number, previous: number) =>
      formatDelta(current, previous, locale, t),
    userAgent: (agent: string | null | undefined) =>
      describeUserAgent(agent, t),
    markup: (bps: number) => formatMarkup(bps, locale),
    count: (count: number) => formatCount(count, locale),
    share: (share: number) => formatShare(share, locale),
    cost: (nanoUsd: number) => formatCost(nanoUsd, tag),
    costTick: (usd: number) => formatCostTick(usd, locale),
    tokens: (count: number) => formatTokens(count, tag),
    credits: (micros: number) => formatCredits(micros, locale),
    money: (cents: number) => formatMoney(cents, locale),
    moneyShort: (cents: number) => formatMoneyShort(cents, locale),
    month: (month: string) => formatMonth(month, locale),
    shortMonth: (month: string) => formatMonth(month, locale, true),
  };
}

export type AdminFormat = ReturnType<typeof useAdminFormat>;

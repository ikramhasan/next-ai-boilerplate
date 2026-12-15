import { useLocale } from "next-intl";
import { intlLocale } from "@/i18n/config";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatCredits } from "@/lib/credits/format";
import {
  formatCostTick,
  formatCount,
  formatLongDay,
  formatShare,
  formatShortDay,
} from "./usage-format";

/**
 * The usage page's formatters bound to the page's locale. A hook, so it
 * works in client components and in server components that are not async.
 */
export function useUsageFormat() {
  const locale = useLocale();
  const tag = intlLocale(locale);
  return {
    locale,
    count: (count: number) => formatCount(count, locale),
    share: (share: number) => formatShare(share, locale),
    shortDay: (day: string) => formatShortDay(day, locale),
    longDay: (day: string) => formatLongDay(day, locale),
    cost: (nanoUsd: number) => formatCost(nanoUsd, tag),
    costTick: (usd: number) => formatCostTick(usd, locale),
    tokens: (count: number) => formatTokens(count, tag),
    credits: (micros: number) => formatCredits(micros, locale),
  };
}
export type UsageFormat = ReturnType<typeof useUsageFormat>;

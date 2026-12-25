"use client";

import { useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { SettingsSection } from "@/components/settings/settings-section";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { intlLocale, type Locale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { formatCredits } from "@/lib/credits/format";
import {
  type CreditUsage,
  type CreditUsageSource,
  USAGE_DAYS,
} from "@/lib/credits/usage-types";

/*
 * Settings → Usage: what the user's credits paid for over the last 30 days.
 * One card with the total and a bar per day (in the user's time zone), one
 * with the chats that used them, largest first, each a link to the chat.
 * Credits only: no money, tokens or models. Nothing to act on but the
 * links, so no other controls; a period without usage is one line.
 */

export function UsageView({ usage }: { usage: CreditUsage }) {
  const t = useTranslations("settings.creditUsage");
  const locale = useLocale() as Locale;
  const total = (
    <span className="text-sm font-medium text-foreground tabular-nums">
      {t("credits", { amount: formatCredits(usage.totalMicros, locale) })}
    </span>
  );
  if (usage.totalMicros <= 0) {
    return (
      <SettingsSection title={t("lastDays", { days: USAGE_DAYS })}>
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      </SettingsSection>
    );
  }
  return (
    <>
      <SettingsSection
        id="usage-days"
        title={t("lastDays", { days: USAGE_DAYS })}
        action={total}
      >
        <UsageDaysChart days={usage.days} locale={locale} />
      </SettingsSection>
      <SettingsSection id="usage-chats" title={t("byChat")}>
        <UsageSourceList sources={usage.sources} locale={locale} />
      </SettingsSection>
    </>
  );
}

function dayFormat(locale: Locale, options: Intl.DateTimeFormatOptions) {
  // Days are calendar dates (`YYYY-MM-DD`), formatted at noon UTC so no
  // zone moves them across midnight.
  const format = new Intl.DateTimeFormat(intlLocale(locale), {
    ...options,
    timeZone: "UTC",
  });
  return (day: string) => format.format(new Date(`${day}T12:00:00Z`));
}

function UsageDaysChart({
  days,
  locale,
}: {
  days: CreditUsage["days"];
  locale: Locale;
}) {
  const t = useTranslations("settings.creditUsage");
  const config = {
    credits: { label: t("chartLabel"), color: "var(--chart-1)" },
  } satisfies ChartConfig;
  const shortDay = dayFormat(locale, { month: "short", day: "numeric" });
  const longDay = dayFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  // Compact ("12K") so the axis keeps its width at any amount; small
  // amounts keep two significant digits so a light month's ticks (0.05,
  // 0.1 …) stay distinct.
  const axisFormat = new Intl.NumberFormat(intlLocale(locale), {
    notation: "compact",
    maximumFractionDigits: 1,
    maximumSignificantDigits: 2,
    roundingPriority: "morePrecision",
  });
  const data = days.map((day) => ({
    day: day.day,
    credits: day.creditMicros / MICRO_CREDITS_PER_CREDIT,
  }));
  // Label the first and last day only; the tooltip gives the rest.
  const first = days[0]?.day;
  const last = days.at(-1)?.day;
  const ticks = first && last ? [...new Set([first, last])] : undefined;
  return (
    <ChartContainer
      config={config}
      role="figure"
      aria-label={t("chartLabel")}
      className="aspect-auto h-44 w-full"
    >
      <BarChart
        data={data}
        margin={{ top: 4, right: 20, bottom: 0, left: 0 }}
        barCategoryGap="20%"
        accessibilityLayer
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          ticks={ticks}
          interval={0}
          tickFormatter={shortDay}
        />
        <YAxis
          width={44}
          tickLine={false}
          axisLine={false}
          tickFormatter={axisFormat.format}
        />
        <ChartTooltip
          cursor={{ radius: 4 }}
          content={
            <ChartTooltipContent
              hideIndicator
              labelFormatter={(label) =>
                typeof label === "string" ? longDay(label) : null
              }
              formatter={(value) => (
                <span className="font-medium text-foreground tabular-nums">
                  {t("credits", {
                    amount: formatCredits(
                      Number(value) * MICRO_CREDITS_PER_CREDIT,
                      locale,
                    ),
                  })}
                </span>
              )}
            />
          }
        />
        <Bar
          dataKey="credits"
          fill="var(--color-credits)"
          radius={[4, 4, 0, 0]}
          maxBarSize={20}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}

function sourceKey(source: CreditUsageSource): string {
  return source.kind === "chat" ? source.chatId : source.kind;
}

function UsageSourceList({
  sources,
  locale,
}: {
  sources: readonly CreditUsageSource[];
  locale: Locale;
}) {
  const t = useTranslations("settings.creditUsage");
  const label = (source: CreditUsageSource) => {
    switch (source.kind) {
      case "chat":
        return source.title ?? t("untitled");
      case "dictation":
        return t("dictation");
      case "transcription":
        return t("transcription");
      case "deleted":
        return t("deleted");
      case "more":
        return t("more", { count: source.count });
    }
  };
  return (
    <ul data-slot="usage-sources" className="-mx-2 flex flex-col">
      {sources.map((source) => {
        const row = (
          <>
            <span
              data-muted={
                source.kind === "chat" && source.title !== null
                  ? undefined
                  : true
              }
              className="min-w-0 flex-1 truncate text-sm text-foreground data-muted:text-muted-foreground"
            >
              {label(source)}
            </span>
            <span
              aria-hidden
              className="shrink-0 text-sm text-muted-foreground tabular-nums"
            >
              {formatCredits(source.creditMicros, locale)}
            </span>
            <span className="sr-only">
              {t("credits", {
                amount: formatCredits(source.creditMicros, locale),
              })}
            </span>
          </>
        );
        const rowClass =
          "flex min-h-11 items-center gap-4 rounded-xl px-2 py-2";
        return (
          <li
            key={sourceKey(source)}
            className="border-b border-separator/60 last:border-b-0"
          >
            {source.kind === "chat" ? (
              <Link
                href={`/chat/${source.chatId}`}
                className={`${rowClass} outline-none [transition:background-color_100ms_var(--ease-out)] hover:bg-default/60 focus-visible:focus-ring`}
              >
                {row}
              </Link>
            ) : (
              <div className={rowClass}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

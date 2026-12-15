"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { useUsageFormat } from "@/components/usage/use-usage-format";
import { NANO_USD_PER_USD } from "@/lib/ai/pricing/format";

/*
 * The overview's trends by UTC day: sign-ups, active users (started a
 * turn that day) or spend, one at a time, drawn like the usage page's
 * chart (same bars, axis and tooltip). Days without any are zero-height
 * bars, so the x-axis is always the whole range.
 */

export interface AdminTrendDay {
  /** `YYYY-MM-DD` (UTC). */
  day: string;
  signups: number;
  activeUsers: number;
  costNanoUsd: number;
}

type Metric = "signups" | "activeUsers" | "spend";

/** In toggle order; words in `admin.trends.<metric>`. */
const METRICS: readonly Metric[] = ["signups", "activeUsers", "spend"];

const COLORS: Record<Metric, string> = {
  signups: "var(--chart-1)",
  activeUsers: "var(--chart-3)",
  spend: "var(--chart-2)",
};

export function AdminTrendChart({
  days,
  className,
}: {
  days: readonly AdminTrendDay[];
  className?: string;
}) {
  const t = useTranslations("admin.trends");
  const format = useUsageFormat();
  const config = Object.fromEntries(
    METRICS.map((entry) => [
      entry,
      { label: t(`${entry}.series`), color: COLORS[entry] },
    ]),
  ) satisfies ChartConfig;
  const [metric, setMetric] = useState<Metric>("signups");
  const data = days.map((day) => ({
    day: day.day,
    signups: day.signups,
    activeUsers: day.activeUsers,
    spend: day.costNanoUsd / NANO_USD_PER_USD,
  }));
  const first = days[0]?.day;
  const last = days.at(-1)?.day;
  const ticks = first && last ? [...new Set([first, last])] : undefined;
  // Sign-ups and spend add up over the range; active users do not.
  let total: string | null = null;
  if (metric === "spend") {
    total = format.cost(days.reduce((sum, day) => sum + day.costNanoUsd, 0));
  } else if (metric === "signups") {
    total = format.count(days.reduce((sum, day) => sum + day.signups, 0));
  }
  const formatValue = (value: unknown) => {
    if (typeof value !== "number") {
      return String(value);
    }
    return metric === "spend"
      ? format.cost(value * NANO_USD_PER_USD)
      : format.count(value);
  };

  return (
    <Widget className={className}>
      <WidgetHeader className="flex-wrap gap-y-1 py-1">
        <WidgetTitle>{t("title")}</WidgetTitle>
        <ToggleGroup
          aria-label={t("measure")}
          size="sm"
          value={[metric]}
          onValueChange={(values: unknown[]) => {
            const next = METRICS.find((entry) => values.includes(entry));
            if (next) {
              setMetric(next);
            }
          }}
          className="rounded-3xl bg-default"
        >
          {METRICS.map((entry) => (
            <ToggleGroupItem key={entry} value={entry} className="px-3">
              {t(`${entry}.label`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-3 px-2 pb-2 @lg:px-4 @lg:pb-4">
        <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 @lg:px-0">
          <span className="text-muted-foreground text-xs">
            {t(`${metric}.caption`)}
          </span>
          {total ? (
            <span className="text-muted-foreground text-xs tabular-nums">
              {t.rich("total", {
                total,
                figure: (chunks) => (
                  <span className="font-medium text-foreground">{chunks}</span>
                ),
              })}
            </span>
          ) : null}
        </div>
        <ChartContainer
          config={config}
          className="aspect-auto h-56 w-full"
          initialDimension={{ width: 640, height: 224 }}
        >
          <BarChart
            data={data}
            margin={{ top: 8, right: 20, bottom: 0, left: 0 }}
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
              tickFormatter={format.shortDay}
            />
            {metric === "spend" ? (
              <YAxis
                width={56}
                tickLine={false}
                axisLine={false}
                tickFormatter={format.costTick}
              />
            ) : (
              <YAxis
                width={44}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                tickFormatter={(value: number) => format.tokens(value)}
              />
            )}
            <ChartTooltip
              cursor={{ radius: 4 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(label) =>
                    typeof label === "string" ? format.longDay(label) : null
                  }
                  valueFormatter={formatValue}
                />
              }
            />
            <Bar
              dataKey={metric}
              fill={`var(--color-${metric})`}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </WidgetContent>
    </Widget>
  );
}

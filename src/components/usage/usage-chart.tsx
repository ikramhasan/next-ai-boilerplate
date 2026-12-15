"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Widget,
  WidgetContent,
  WidgetFooter,
  WidgetHeader,
  WidgetLegend,
  WidgetLegendItem,
  WidgetTitle,
} from "@/components/ui/widget";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { NANO_USD_PER_USD } from "@/lib/ai/pricing/format";
import { UsageDailyTable } from "./usage-daily-table";
import { COST_COLOR, TOKEN_SERIES } from "./usage-series";
import { useUsageFormat } from "./use-usage-format";

/*
 * The range by UTC day. Cost (default) is one series in the first chart
 * color; tokens stack the four types in chart-color order. One y-axis at a
 * time, never both. Days without usage are zero-height columns, so the
 * x-axis is the whole range. The tooltip follows the pointer and, with the
 * chart focused, the arrow keys (Recharts' accessibility layer); the daily
 * table under the chart carries the same numbers without either.
 */

export type UsageDay = UsageTotals & { day: string };

type Metric = "cost" | "tokens";

/** Draw the daily limit as a reference line once a day reaches this share. */
const SHOW_CAP_FROM = 0.5;

function usd(nanoUsd: number) {
  return nanoUsd / NANO_USD_PER_USD;
}

export function UsageChart({
  days,
  capNanoUsd,
  className,
}: {
  /** Every UTC day of the range, oldest first, zero-filled. */
  days: readonly UsageDay[];
  capNanoUsd: number;
  className?: string;
}) {
  const t = useTranslations("usage");
  const format = useUsageFormat();
  const config = {
    cost: { label: t("table.cost"), color: COST_COLOR },
    ...Object.fromEntries(
      TOKEN_SERIES.map((series) => [
        series.key,
        { label: t(`series.${series.key}`), color: series.color },
      ]),
    ),
  } satisfies ChartConfig;
  const [metric, setMetric] = useState<Metric>("cost");
  const data = days.map((day) => ({ ...day, cost: usd(day.costNanoUsd) }));
  const byDay = new Map(days.map((day) => [day.day, day]));
  const maxCost = Math.max(0, ...days.map((day) => day.costNanoUsd));
  const showCap = metric === "cost" && maxCost >= capNanoUsd * SHOW_CAP_FROM;
  // Label the first and last day only; the tooltip and table give the rest.
  const first = days[0]?.day;
  const last = days.at(-1)?.day;
  const ticks = first && last ? [...new Set([first, last])] : undefined;

  function formatValue(value: unknown) {
    if (typeof value !== "number") {
      return String(value);
    }
    return metric === "cost"
      ? format.cost(value * NANO_USD_PER_USD)
      : format.count(value);
  }

  function tooltipDetail(day: UsageDay) {
    if (metric !== "cost") {
      return t("chart.tokenCount", { count: format.count(day.totalTokens) });
    }
    return day.unpricedCalls > 0
      ? t("chart.callsUnpriced", {
          count: day.modelCalls,
          unpriced: format.count(day.unpricedCalls),
        })
      : t("chart.calls", { count: day.modelCalls });
  }

  function tooltipLabel(label: unknown) {
    const day = typeof label === "string" ? byDay.get(label) : undefined;
    if (!day) {
      return null;
    }
    return (
      <div className="grid gap-0.5">
        <span className="text-foreground">{format.longDay(day.day)}</span>
        <span className="font-normal">{tooltipDetail(day)}</span>
      </div>
    );
  }

  return (
    <Widget className={className}>
      <WidgetHeader className="flex-wrap gap-y-1 py-1">
        <WidgetTitle>{t("chart.title")}</WidgetTitle>
        <ToggleGroup
          aria-label={t("chart.measure")}
          size="sm"
          value={[metric]}
          onValueChange={(values: unknown[]) => {
            const next = values[0];
            if (next === "cost" || next === "tokens") {
              setMetric(next);
            }
          }}
          className="rounded-3xl bg-default"
        >
          <ToggleGroupItem value="cost" className="px-3">
            {t("table.cost")}
          </ToggleGroupItem>
          <ToggleGroupItem value="tokens" className="px-3">
            {t("chart.tokens")}
          </ToggleGroupItem>
        </ToggleGroup>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-3 px-2 pb-2 @lg:px-4 @lg:pb-4">
        <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 @lg:px-0">
          <span className="text-xs text-muted-foreground">
            {metric === "cost"
              ? t("chart.costCaption")
              : t("chart.tokensCaption")}
          </span>
          {metric === "tokens" ? (
            <WidgetLegend className="flex-wrap gap-y-1">
              {TOKEN_SERIES.map((series) => (
                <WidgetLegendItem key={series.key} color={series.color}>
                  {t(`series.${series.key}`)}
                </WidgetLegendItem>
              ))}
            </WidgetLegend>
          ) : null}
        </div>
        <ChartContainer
          config={config}
          className="aspect-auto h-60 w-full"
          initialDimension={{ width: 640, height: 240 }}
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
            {metric === "cost" ? (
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
                tickFormatter={(value: number) => format.tokens(value)}
              />
            )}
            <ChartTooltip
              cursor={{ radius: 4 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(label) => tooltipLabel(label)}
                  valueFormatter={formatValue}
                />
              }
            />
            {metric === "cost" ? (
              <Bar
                dataKey="cost"
                fill="var(--color-cost)"
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              />
            ) : (
              TOKEN_SERIES.map((series, index) => (
                <Bar
                  key={series.key}
                  dataKey={series.key}
                  stackId="tokens"
                  fill={`var(--color-${series.key})`}
                  // A 2px surface-colored gap between stacked segments.
                  stroke="var(--surface)"
                  strokeWidth={1}
                  radius={index === TOKEN_SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                  maxBarSize={24}
                  isAnimationActive={false}
                />
              ))
            )}
            {showCap ? (
              <ReferenceLine
                y={usd(capNanoUsd)}
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                ifOverflow="extendDomain"
                label={{
                  value: t("chart.dailyLimit", {
                    cap: format.cost(capNanoUsd),
                  }),
                  position: "insideTopLeft",
                  fill: "var(--muted-foreground)",
                  fontSize: 10,
                }}
              />
            ) : null}
          </BarChart>
        </ChartContainer>
      </WidgetContent>
      <WidgetFooter className="pt-1 pb-1.5 ps-1.5 pe-1.5">
        <Collapsible className="w-full">
          <CollapsibleTrigger className="flex h-9 w-full items-center gap-2 rounded-xl px-2.5 text-start text-sm font-medium text-muted-foreground hover:text-foreground">
            {t("chart.dailyTable")}
            <CollapsibleIndicator />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <UsageDailyTable days={days} className="pt-1" />
          </CollapsibleContent>
        </Collapsible>
      </WidgetFooter>
    </Widget>
  );
}

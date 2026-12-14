"use client";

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
import {
  formatCount,
  formatLongDay,
  formatShortDay,
} from "@/components/usage/usage-format";
import {
  formatCost,
  formatTokens,
  NANO_USD_PER_USD,
} from "@/lib/ai/pricing/format";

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

const METRICS: { value: Metric; label: string; caption: string }[] = [
  { value: "signups", label: "Sign-ups", caption: "New accounts per day" },
  {
    value: "activeUsers",
    label: "Active",
    caption: "People who started a turn, per day",
  },
  { value: "spend", label: "Spend", caption: "Model spend per day, USD" },
];

const config = {
  signups: { label: "Sign-ups", color: "var(--chart-1)" },
  activeUsers: { label: "Active users", color: "var(--chart-3)" },
  spend: { label: "Spend", color: "var(--chart-2)" },
} satisfies ChartConfig;

function costTick(value: number) {
  if (value === 0) {
    return "$0";
  }
  if (value >= 10_000) {
    return `$${formatTokens(value)}`;
  }
  if (value >= 10) {
    return `$${formatCount(value)}`;
  }
  return formatCost(value * NANO_USD_PER_USD);
}

export function AdminTrendChart({
  days,
  className,
}: {
  days: readonly AdminTrendDay[];
  className?: string;
}) {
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
  const caption = METRICS.find((entry) => entry.value === metric)?.caption;
  // Sign-ups and spend add up over the range; active users do not.
  let total: string | null = null;
  if (metric === "spend") {
    total = formatCost(days.reduce((sum, day) => sum + day.costNanoUsd, 0));
  } else if (metric === "signups") {
    total = formatCount(days.reduce((sum, day) => sum + day.signups, 0));
  }
  const formatValue = (value: unknown) => {
    if (typeof value !== "number") {
      return String(value);
    }
    return metric === "spend"
      ? formatCost(value * NANO_USD_PER_USD)
      : formatCount(value);
  };

  return (
    <Widget className={className}>
      <WidgetHeader className="flex-wrap gap-y-1 py-1">
        <WidgetTitle>Trends</WidgetTitle>
        <ToggleGroup
          aria-label="Chart measure"
          size="sm"
          value={[metric]}
          onValueChange={(values: unknown[]) => {
            const next = METRICS.find((entry) => values.includes(entry.value));
            if (next) {
              setMetric(next.value);
            }
          }}
          className="rounded-3xl bg-default"
        >
          {METRICS.map((entry) => (
            <ToggleGroupItem
              key={entry.value}
              value={entry.value}
              className="px-3"
            >
              {entry.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-3 px-2 pb-2 @lg:px-4 @lg:pb-4">
        <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 @lg:px-0">
          <span className="text-muted-foreground text-xs">{caption} · UTC</span>
          {total ? (
            <span className="text-muted-foreground text-xs tabular-nums">
              Total <span className="font-medium text-foreground">{total}</span>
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
              tickFormatter={formatShortDay}
            />
            {metric === "spend" ? (
              <YAxis
                width={56}
                tickLine={false}
                axisLine={false}
                tickFormatter={costTick}
              />
            ) : (
              <YAxis
                width={44}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                tickFormatter={(value: number) => formatTokens(value)}
              />
            )}
            <ChartTooltip
              cursor={{ radius: 4 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(label) =>
                    typeof label === "string" ? formatLongDay(label) : null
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

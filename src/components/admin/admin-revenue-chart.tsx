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
  WidgetLegend,
  WidgetLegendItem,
  WidgetTitle,
} from "@/components/ui/widget";
import { useUsageFormat } from "@/components/usage/use-usage-format";
import type { RevenuePeriod } from "@/lib/admin/revenue";
import type { RevenueBucket } from "@/lib/admin/revenue-math";
import { useAdminFormat } from "./use-admin-format";

/*
 * MRR over the range, by day, week or month (by its length): what it was
 * at each period's end (the range's end, for the last), or how it moved:
 * gains above the line (new, expansion, reactivation), losses below it
 * (contraction, churn).
 */

type View = "mrr" | "movements";
const VIEWS: readonly View[] = ["mrr", "movements"];

const MOVEMENTS = [
  { key: "new", color: "var(--chart-1)", sign: 1 },
  { key: "expansion", color: "var(--chart-3)", sign: 1 },
  { key: "reactivation", color: "var(--chart-5)", sign: 1 },
  { key: "contraction", color: "var(--chart-4)", sign: -1 },
  { key: "churn", color: "var(--danger)", sign: -1 },
] as const;

type MovementKey = (typeof MOVEMENTS)[number]["key"];

const CENTS: Record<MovementKey, keyof RevenuePeriod> = {
  new: "newCents",
  expansion: "expansionCents",
  reactivation: "reactivationCents",
  contraction: "contractionCents",
  churn: "churnCents",
};

export function AdminRevenueChart({
  periods,
  bucket,
}: {
  periods: readonly RevenuePeriod[];
  bucket: RevenueBucket;
}) {
  const t = useTranslations("admin.revenue.chart");
  const format = useAdminFormat();
  const days = useUsageFormat();
  // A period by its first day: `Dec 14` / `Dec` on the axis, in full in
  // the tooltip.
  const tick = (start: string) =>
    bucket === "month"
      ? format.shortMonth(start.slice(0, 7))
      : days.shortDay(start);
  const title = (start: string) => {
    if (bucket === "month") {
      return format.month(start.slice(0, 7));
    }
    const day = format.dayParam(start);
    return bucket === "week" ? t("weekOf", { day }) : day;
  };
  const [view, setView] = useState<View>("mrr");
  const config = {
    mrr: { label: t("mrr"), color: "var(--chart-1)" },
    ...Object.fromEntries(
      MOVEMENTS.map((item) => [
        item.key,
        { label: t(`movements.${item.key}`), color: item.color },
      ]),
    ),
  } satisfies ChartConfig;
  // Dollars on the axis; each movement signed (losses below the line).
  const data = periods.map((period) => ({
    start: period.start,
    mrr: period.mrrCents / 100,
    ...Object.fromEntries(
      MOVEMENTS.map((item) => [
        item.key,
        (item.sign * Number(period[CENTS[item.key]])) / 100,
      ]),
    ),
  }));
  const first = periods[0]?.start;
  const last = periods.at(-1)?.start;
  const ticks = first && last ? [...new Set([first, last])] : undefined;
  const money = (value: unknown) =>
    typeof value === "number"
      ? format.money(Math.round(value * 100))
      : String(value);

  return (
    <Widget>
      <WidgetHeader className="flex-wrap gap-y-1 py-1">
        <WidgetTitle>{t("title")}</WidgetTitle>
        <ToggleGroup
          aria-label={t("view")}
          size="sm"
          value={[view]}
          onValueChange={(values: unknown[]) => {
            const next = VIEWS.find((entry) => values.includes(entry));
            if (next) {
              setView(next);
            }
          }}
          className="rounded-3xl bg-default"
        >
          {VIEWS.map((entry) => (
            <ToggleGroupItem key={entry} value={entry} className="px-3">
              {t(`views.${entry}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-3 px-2 pb-2 @lg:px-4 @lg:pb-4">
        <ChartContainer
          config={config}
          className="aspect-auto h-60 w-full"
          initialDimension={{ width: 640, height: 240 }}
        >
          <BarChart
            data={data}
            margin={{ top: 8, right: 20, bottom: 0, left: 0 }}
            barCategoryGap="20%"
            stackOffset="sign"
            accessibilityLayer
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="start"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              ticks={ticks}
              interval={0}
              tickFormatter={tick}
            />
            <YAxis
              width={64}
              tickLine={false}
              axisLine={false}
              tickFormatter={(usd: number) =>
                usd < 0 ? `-${format.costTick(-usd)}` : format.costTick(usd)
              }
            />
            <ChartTooltip
              cursor={{ radius: 4 }}
              content={
                <ChartTooltipContent
                  indicator="line"
                  labelFormatter={(label) =>
                    typeof label === "string" ? title(label) : null
                  }
                  valueFormatter={money}
                />
              }
            />
            {view === "mrr" ? (
              <Bar
                dataKey="mrr"
                fill="var(--color-mrr)"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
                isAnimationActive={false}
              />
            ) : (
              MOVEMENTS.map((item) => (
                <Bar
                  key={item.key}
                  dataKey={item.key}
                  stackId="movements"
                  fill={`var(--color-${item.key})`}
                  maxBarSize={32}
                  isAnimationActive={false}
                />
              ))
            )}
          </BarChart>
        </ChartContainer>
        {view === "movements" ? (
          <WidgetLegend className="flex-wrap gap-x-4 gap-y-1 px-2 @lg:px-0">
            {MOVEMENTS.map((item) => (
              <WidgetLegendItem key={item.key} color={item.color}>
                {t(`movements.${item.key}`)}
              </WidgetLegendItem>
            ))}
          </WidgetLegend>
        ) : null}
      </WidgetContent>
    </Widget>
  );
}

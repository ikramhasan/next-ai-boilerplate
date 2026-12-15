import type { UsageSummary as UsageSummaryData } from "@/lib/ai/chat/data";
import { UsageChart, type UsageDay } from "./usage-chart";
import { UsageEmpty } from "./usage-empty";
import { UsageModelTable } from "./usage-model-table";
import { daysBetween, USAGE_RANGES, type UsageRange } from "./usage-range";
import {
  UsageRangeBody,
  UsageRangeControl,
  UsageRangeProvider,
} from "./usage-range-control";
import { UsageSummary } from "./usage-summary";
import { UsageToday, type UsageTodayData } from "./usage-today";
import { UsageTokenBreakdown } from "./usage-token-breakdown";
import { UsageToolTable } from "./usage-tool-table";

/*
 * Everything under the usage page's title, from plain props: the range
 * switch, then (for a range with usage) the spend headline, today's spend
 * against the cap, tokens by type, the chart by day and the table by
 * model. Stories render it with fixtures; the page with the user's data.
 */

export interface UsageDashboardProps {
  range: UsageRange;
  summary: UsageSummaryData;
  today: UsageTodayData;
}

function zeroDay(day: string): UsageDay {
  return {
    day,
    inputTokens: 0,
    inputNoCacheTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costNanoUsd: 0,
    cost: 0,
    modelCalls: 0,
    unpricedCalls: 0,
    interruptedCalls: 0,
  };
}

/** Every UTC day of the summary's range, oldest first, zero-filled. */
function everyDay(summary: UsageSummaryData): UsageDay[] {
  const byDay = new Map(summary.byDay.map((day) => [day.day, day]));
  return daysBetween(summary.from, summary.to).map(
    (day) => byDay.get(day) ?? zeroDay(day),
  );
}

export function UsageDashboard({ range, summary, today }: UsageDashboardProps) {
  const label =
    USAGE_RANGES.find((entry) => entry.value === range)?.label ?? "30 days";
  return (
    <UsageRangeProvider>
      <div className="@container flex flex-col gap-3">
        <UsageToolbar range={range} />
        <UsageRangeBody className="flex flex-col gap-3">
          {summary.totals.modelCalls === 0 ? (
            <UsageEmpty
              rangeLabel={`the last ${label}`}
              capNanoUsd={today.capNanoUsd}
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
                <UsageSummary
                  totals={summary.totals}
                  credits={summary.credits}
                  tools={summary.tools}
                  rangeLabel={`Last ${label}`}
                  className="@4xl:col-span-2"
                />
                <UsageToday today={today} />
              </div>
              <UsageTokenBreakdown totals={summary.totals} />
              <UsageChart
                days={everyDay(summary)}
                capNanoUsd={today.capNanoUsd}
              />
              <UsageModelTable
                models={summary.byModel}
                totalCostNanoUsd={summary.totals.costNanoUsd}
              />
              {summary.tools && summary.tools.byOperation.length > 0 ? (
                <UsageToolTable tools={summary.tools} />
              ) : null}
            </>
          )}
        </UsageRangeBody>
      </div>
    </UsageRangeProvider>
  );
}

/** The range switch and the UTC note (also drawn by the skeleton). */
export function UsageToolbar({ range }: { range?: UsageRange }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {range ? (
        <UsageRangeControl value={range} />
      ) : (
        <div
          aria-hidden
          className="h-9 w-[15.5rem] rounded-3xl bg-default md:h-8"
        />
      )}
      <p className="text-xs text-muted-foreground">
        Days are UTC, like the daily limit.
      </p>
    </div>
  );
}

import { cn } from "cn";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatCount, formatShare } from "./usage-format";
import { InterruptedNote } from "./usage-interrupted-note";
import { cacheShare } from "./usage-series";
import { UnpricedNote } from "./usage-unpriced-note";

/**
 * The range's headline: what it cost (the page's one hero figure), then
 * total tokens, model calls and the share of input served from cache.
 */
export function UsageSummary({
  totals,
  rangeLabel,
  className,
}: {
  totals: UsageTotals;
  /** e.g. "Last 30 days". */
  rangeLabel: string;
  className?: string;
}) {
  const share = cacheShare(totals);
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>Spend</WidgetTitle>
        <WidgetDescription>{rangeLabel}</WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Cost</span>
          <span className="text-5xl font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">
            {formatCost(totals.costNanoUsd)}
          </span>
          {totals.unpricedCalls > 0 ? (
            <UnpricedNote count={totals.unpricedCalls} className="mt-1" />
          ) : null}
          {totals.interruptedCalls > 0 ? (
            <InterruptedNote
              count={totals.interruptedCalls}
              className={totals.unpricedCalls > 0 ? undefined : "mt-1"}
            />
          ) : null}
        </div>
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3 border-t border-separator pt-4">
          <Figure
            label="Total tokens"
            value={formatTokens(totals.totalTokens)}
            detail={formatCount(totals.totalTokens)}
          />
          <Figure
            label="Model calls"
            value={formatCount(totals.modelCalls)}
            detail="incl. retries"
          />
          <Figure
            label="Cached input"
            value={formatShare(share)}
            detail={`${formatTokens(totals.cacheReadTokens)} of ${formatTokens(totals.inputTokens)}`}
          />
        </dl>
      </WidgetContent>
    </Widget>
  );
}

function Figure({
  label,
  value,
  detail,
  className,
}: {
  label: string;
  value: string;
  detail: string;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tracking-tight text-foreground">
        {value}
      </dd>
      <dd className="truncate text-xs text-muted-foreground tabular-nums">
        {detail}
      </dd>
    </div>
  );
}

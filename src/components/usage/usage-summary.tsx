import { cn } from "cn";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { ToolUsage, UsageCredits, UsageTotals } from "@/lib/ai/chat/data";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatCredits } from "@/lib/credits/format";
import { formatCount, formatShare } from "./usage-format";
import { InterruptedNote } from "./usage-interrupted-note";
import { cacheShare } from "./usage-series";
import { UnpricedNote } from "./usage-unpriced-note";

/** Nano-dollars per micro-credit (1 credit = $0.01). */
const NANO_USD_PER_MICRO_CREDIT = 10;

/**
 * The range's headline: what it cost (the page's one hero figure: model
 * calls and tool requests), then total tokens, model calls and the share of
 * input served from cache, and (when given) what it was charged in credits
 * against what it cost.
 */
export function UsageSummary({
  totals,
  credits,
  tools,
  rangeLabel,
  className,
}: {
  totals: UsageTotals;
  /** Credits charged and the estimated cost basis, for the margin. */
  credits?: UsageCredits;
  /** What tools paid providers for, added to the cost and the credits. */
  tools?: ToolUsage;
  /** e.g. "Last 30 days". */
  rangeLabel: string;
  className?: string;
}) {
  const share = cacheShare(totals);
  const toolCost = tools?.costNanoUsd ?? 0;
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
            {formatCost(totals.costNanoUsd + toolCost)}
          </span>
          {toolCost > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              Includes {formatCost(toolCost)} of tool requests
            </span>
          ) : null}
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
          {credits ? (
            <CreditFigures totals={totals} credits={credits} tools={tools} />
          ) : null}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

/**
 * Charged against cost: the credits charged (and their dollar value), the
 * margin over everything they were charged for (the provider's cost plus
 * the estimated part), and that estimated part (unpriced calls at a
 * fallback price, stopped calls' estimated output; not in "Cost").
 */
function CreditFigures({
  totals,
  credits,
  tools,
}: {
  totals: UsageTotals;
  credits: UsageCredits;
  tools?: ToolUsage;
}) {
  const creditMicros = credits.creditMicros + (tools?.creditMicros ?? 0);
  const chargedNanoUsd = creditMicros * NANO_USD_PER_MICRO_CREDIT;
  const basis =
    totals.costNanoUsd +
    (tools?.costNanoUsd ?? 0) +
    credits.estimatedCostNanoUsd;
  const margin = chargedNanoUsd - basis;
  return (
    <>
      <Figure
        label="Credits charged"
        value={formatCredits(creditMicros)}
        detail={formatCost(chargedNanoUsd)}
      />
      <Figure
        label="Margin"
        value={formatCost(margin)}
        detail={marginDetail(margin, basis)}
      />
      <Figure
        label="Estimated cost"
        value={formatCost(credits.estimatedCostNanoUsd)}
        detail="Not in cost"
      />
    </>
  );
}

function marginDetail(margin: number, basis: number): string {
  if (margin < 0) {
    return "Charged less than cost";
  }
  return basis > 0 ? `${formatShare(margin / basis)} on cost` : "No cost";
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

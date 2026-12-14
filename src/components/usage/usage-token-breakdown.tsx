import { cn } from "cn";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { formatTokens } from "@/lib/ai/pricing/format";
import { formatCount, formatShare } from "./usage-format";
import { TOKEN_SERIES } from "./usage-series";

/**
 * The range's tokens split by type: a thin segmented bar (one whole, the
 * parts in chart-color order) over a list that names each part with its
 * amount and share, so the bar itself needs no text.
 */
export function UsageTokenBreakdown({
  totals,
  className,
}: {
  totals: UsageTotals;
  className?: string;
}) {
  const total = TOKEN_SERIES.reduce(
    (sum, series) => sum + totals[series.key],
    0,
  );
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>Tokens by type</WidgetTitle>
        <WidgetDescription className="tabular-nums">
          {formatCount(totals.totalTokens)} total
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-4">
        <div
          role="img"
          aria-label={TOKEN_SERIES.map(
            (series) =>
              `${series.label} ${formatShare(total ? totals[series.key] / total : 0)}`,
          ).join(", ")}
          // The 2px gaps show the surface; an empty bar is a default track.
          className={cn(
            "flex h-2 w-full gap-0.5 overflow-hidden rounded-full",
            total === 0 && "bg-default",
          )}
        >
          {total > 0
            ? TOKEN_SERIES.map((series) =>
                totals[series.key] > 0 ? (
                  <span
                    key={series.key}
                    className="h-full min-w-0.5 first:rounded-s-full last:rounded-e-full"
                    style={{
                      flexGrow: totals[series.key],
                      flexBasis: 0,
                      backgroundColor: series.color,
                    }}
                  />
                ) : null,
              )
            : null}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 @xl:grid-cols-4">
          {TOKEN_SERIES.map((series) => (
            <div key={series.key} className="flex min-w-0 flex-col gap-0.5">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: series.color }}
                />
                <span className="truncate">{series.label}</span>
              </dt>
              <dd className="flex items-baseline gap-1.5">
                <span className="text-xl font-semibold tracking-tight text-foreground">
                  {formatTokens(totals[series.key])}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatShare(total ? totals[series.key] / total : 0)}
                </span>
              </dd>
              <dd className="truncate text-xs text-muted-foreground tabular-nums">
                {series.key === "outputTokens"
                  ? `incl. ${formatTokens(totals.reasoningTokens)} reasoning`
                  : formatCount(totals[series.key])}
              </dd>
            </div>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

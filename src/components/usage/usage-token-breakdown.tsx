import { cn } from "cn";
import { useTranslations } from "next-intl";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { TOKEN_SERIES } from "./usage-series";
import { useUsageFormat } from "./use-usage-format";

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
  const t = useTranslations("usage");
  const format = useUsageFormat();
  const total = TOKEN_SERIES.reduce(
    (sum, series) => sum + totals[series.key],
    0,
  );
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>{t("tokens.title")}</WidgetTitle>
        <WidgetDescription className="tabular-nums">
          {t("tokens.total", { total: format.count(totals.totalTokens) })}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-4">
        <div
          role="img"
          aria-label={TOKEN_SERIES.map((series) =>
            t("tokens.part", {
              label: t(`series.${series.key}`),
              share: format.share(total ? totals[series.key] / total : 0),
            }),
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
                <span className="truncate">{t(`series.${series.key}`)}</span>
              </dt>
              <dd className="flex items-baseline gap-1.5">
                <span className="text-xl font-semibold tracking-tight text-foreground">
                  {format.tokens(totals[series.key])}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {format.share(total ? totals[series.key] / total : 0)}
                </span>
              </dd>
              <dd className="truncate text-xs text-muted-foreground tabular-nums">
                {series.key === "outputTokens"
                  ? t("tokens.inclReasoning", {
                      tokens: format.tokens(totals.reasoningTokens),
                    })
                  : format.count(totals[series.key])}
              </dd>
            </div>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

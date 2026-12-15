import { cn } from "cn";
import { useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { isModelId, MODELS } from "@/lib/ai/models";
import { COST_COLOR, TOKEN_SERIES } from "./usage-series";
import { useUsageFormat } from "./use-usage-format";

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

/** Display name for a served model id; unknown ids show as they are. */
function modelName(id: string): string {
  return isModelId(id) ? MODELS[id].name : id;
}

/**
 * One row per model that served calls in the range: calls, tokens by
 * type, cost and share of the range's cost (with a thin bar), most
 * expensive first. Wide; scrolls sideways on narrow screens with the model
 * name pinned.
 */
export function UsageModelTable({
  models,
  totalCostNanoUsd,
  className,
}: {
  models: readonly (UsageTotals & { model: string })[];
  totalCostNanoUsd: number;
  className?: string;
}) {
  const t = useTranslations("usage");
  const format = useUsageFormat();
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>{t("models.title")}</WidgetTitle>
        <WidgetDescription>
          {t("models.count", { count: models.length })}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <Table variant="secondary" aria-label={t("models.tableLabel")}>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky start-0 z-10">
                {t("models.model")}
              </TableHead>
              <TableHead className={NUMERIC}>{t("table.calls")}</TableHead>
              {TOKEN_SERIES.map((series) => (
                <TableHead key={series.key} className={NUMERIC}>
                  {t(`series.${series.key}`)}
                </TableHead>
              ))}
              <TableHead className={NUMERIC}>{t("table.cost")}</TableHead>
              <TableHead className="min-w-32 text-end">
                {t("models.shareOfCost")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {models.map((row) => {
              const priced = row.modelCalls - row.unpricedCalls;
              const share =
                totalCostNanoUsd > 0 ? row.costNanoUsd / totalCostNanoUsd : 0;
              return (
                <TableRow key={row.model} className="last:[&>td]:border-b-0">
                  <TableCell className="sticky start-0 z-10 max-w-48 bg-surface font-medium group-data-[variant=secondary]/table:bg-surface">
                    <span className="block truncate" title={row.model}>
                      {modelName(row.model)}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.count(row.modelCalls)}
                  </TableCell>
                  {TOKEN_SERIES.map((series) => (
                    <TableCell key={series.key} className={NUMERIC}>
                      <span title={format.count(row[series.key])}>
                        {format.tokens(row[series.key])}
                      </span>
                    </TableCell>
                  ))}
                  <TableCell className={NUMERIC}>
                    {priced > 0
                      ? format.cost(row.costNanoUsd)
                      : t("models.unknown")}
                    {row.unpricedCalls > 0 && priced > 0 ? (
                      <span className="block text-xs text-muted-foreground">
                        {t("table.unpriced", {
                          count: format.count(row.unpricedCalls),
                        })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex items-center justify-end gap-2">
                      <span
                        aria-hidden
                        className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-default"
                      >
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            share === 0 && "hidden",
                          )}
                          style={{
                            width: `${Math.max(share * 100, 2)}%`,
                            backgroundColor: COST_COLOR,
                          }}
                        />
                      </span>
                      <span className="w-9 text-sm tabular-nums">
                        {totalCostNanoUsd > 0 ? format.share(share) : "–"}
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </WidgetContent>
    </Widget>
  );
}

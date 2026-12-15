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
import type { UsageTotals } from "@/lib/ai/chat/data";
import { TOKEN_SERIES } from "./usage-series";
import { useUsageFormat } from "./use-usage-format";

const NUMERIC = "text-end tabular-nums";

/**
 * The chart's numbers as a table: one row per UTC day with usage, newest
 * first, exact counts. The chart's no-hover, no-color equivalent.
 */
export function UsageDailyTable({
  days,
  className,
}: {
  days: readonly (UsageTotals & { day: string })[];
  className?: string;
}) {
  const t = useTranslations("usage");
  const format = useUsageFormat();
  const used = days.filter((day) => day.modelCalls > 0).reverse();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Table variant="secondary" aria-label={t("daily.tableLabel")}>
        <TableHeader>
          <TableRow>
            <TableHead>{t("daily.day")}</TableHead>
            <TableHead className={NUMERIC}>{t("table.calls")}</TableHead>
            {TOKEN_SERIES.map((series) => (
              <TableHead key={series.key} className={NUMERIC}>
                {t(`series.${series.key}`)}
              </TableHead>
            ))}
            <TableHead className={NUMERIC}>{t("table.cost")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {used.map((day) => (
            <TableRow key={day.day} className="last:[&>td]:border-b-0">
              <TableCell className="whitespace-nowrap">
                {format.longDay(day.day)}
              </TableCell>
              <TableCell className={NUMERIC}>
                {format.count(day.modelCalls)}
              </TableCell>
              {TOKEN_SERIES.map((series) => (
                <TableCell key={series.key} className={NUMERIC}>
                  {format.count(day[series.key])}
                </TableCell>
              ))}
              <TableCell className={cn(NUMERIC, "whitespace-nowrap")}>
                {format.cost(day.costNanoUsd)}
                {day.unpricedCalls > 0 ? (
                  <span className="block text-xs text-muted-foreground">
                    {t("table.unpriced", {
                      count: format.count(day.unpricedCalls),
                    })}
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="px-2.5 pb-2 text-xs text-muted-foreground">
        {t("daily.note")}
      </p>
    </div>
  );
}

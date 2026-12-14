import { cn } from "cn";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { UsageTotals } from "@/lib/ai/chat/data";
import { formatCost } from "@/lib/ai/pricing/format";
import { formatCount, formatLongDay } from "./usage-format";
import { TOKEN_SERIES } from "./usage-series";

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
  const used = days.filter((day) => day.modelCalls > 0).reverse();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Table variant="secondary" aria-label="Usage by day">
        <TableHeader>
          <TableRow>
            <TableHead>Day (UTC)</TableHead>
            <TableHead className={NUMERIC}>Calls</TableHead>
            {TOKEN_SERIES.map((series) => (
              <TableHead key={series.key} className={NUMERIC}>
                {series.label}
              </TableHead>
            ))}
            <TableHead className={NUMERIC}>Cost</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {used.map((day) => (
            <TableRow key={day.day} className="last:[&>td]:border-b-0">
              <TableCell className="whitespace-nowrap">
                {formatLongDay(day.day)}
              </TableCell>
              <TableCell className={NUMERIC}>
                {formatCount(day.modelCalls)}
              </TableCell>
              {TOKEN_SERIES.map((series) => (
                <TableCell key={series.key} className={NUMERIC}>
                  {formatCount(day[series.key])}
                </TableCell>
              ))}
              <TableCell className={cn(NUMERIC, "whitespace-nowrap")}>
                {formatCost(day.costNanoUsd)}
                {day.unpricedCalls > 0 ? (
                  <span className="block text-xs text-muted-foreground">
                    +{formatCount(day.unpricedCalls)} unpriced
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="px-2.5 pb-2 text-xs text-muted-foreground">
        Days without usage are left out.
      </p>
    </div>
  );
}

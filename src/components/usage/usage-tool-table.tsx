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
import type { ToolUsage } from "@/lib/ai/chat/data";
import { formatCost } from "@/lib/ai/pricing/format";
import { describeOperation } from "@/lib/ai/tools/tool-prices";
import { formatCredits } from "@/lib/credits/format";
import { plural } from "./usage-format";

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

/**
 * What tools paid providers for in the range (`tool_charge`), one row per
 * priced operation (`TOOL_PRICES`): how many requests or pages, what they
 * cost and what they were charged in credits. Free operations show at $0.
 */
export function UsageToolTable({
  tools,
  className,
}: {
  tools: ToolUsage;
  className?: string;
}) {
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>Tool requests</WidgetTitle>
        <WidgetDescription>
          {plural(tools.byOperation.length, "operation", "operations")}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <Table variant="secondary" aria-label="Tool requests">
          <TableHeader>
            <TableRow>
              <TableHead className="sticky start-0 z-10">Operation</TableHead>
              <TableHead className={NUMERIC}>Billed</TableHead>
              <TableHead className={NUMERIC}>Cost</TableHead>
              <TableHead className={NUMERIC}>Credits charged</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.byOperation.map((row) => {
              const { label, unit } = describeOperation(row.operation);
              return (
                <TableRow
                  key={row.operation}
                  className="last:[&>td]:border-b-0"
                >
                  <TableCell className="sticky start-0 z-10 max-w-48 bg-surface font-medium group-data-[variant=secondary]/table:bg-surface">
                    <span className="block truncate" title={row.operation}>
                      {label}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {plural(row.units, unit, `${unit}s`)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatCost(row.costNanoUsd)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatCredits(row.creditMicros)}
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

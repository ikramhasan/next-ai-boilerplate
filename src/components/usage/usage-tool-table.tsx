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
import type { ToolUsage } from "@/lib/ai/chat/data";
import { describeOperation } from "@/lib/ai/tools/tool-prices";
import { useUsageFormat } from "./use-usage-format";

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

/**
 * What tools paid providers for in the range (`tool_charge`), one row per
 * priced operation (`TOOL_PRICES`): how many requests or pages, what they
 * cost and what they were charged in credits. Free operations show at $0.
 * Operation names are the providers' (`TOOL_PRICES` labels), like model
 * names: not translated.
 */
export function UsageToolTable({
  tools,
  className,
}: {
  tools: ToolUsage;
  className?: string;
}) {
  const t = useTranslations("usage");
  const format = useUsageFormat();
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>{t("tools.title")}</WidgetTitle>
        <WidgetDescription>
          {t("tools.count", { count: tools.byOperation.length })}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <Table variant="secondary" aria-label={t("tools.tableLabel")}>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky start-0 z-10">
                {t("tools.operation")}
              </TableHead>
              <TableHead className={NUMERIC}>{t("tools.billed")}</TableHead>
              <TableHead className={NUMERIC}>{t("table.cost")}</TableHead>
              <TableHead className={NUMERIC}>
                {t("summary.creditsCharged")}
              </TableHead>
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
                    {t("tools.units", { unit, count: row.units })}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.cost(row.costNanoUsd)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.credits(row.creditMicros)}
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

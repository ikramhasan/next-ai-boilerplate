import { useTranslations } from "next-intl";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { UnpricedNote } from "./usage-unpriced-note";
import { useUsageFormat } from "./use-usage-format";

export interface UsageTodayData {
  spentNanoUsd: number;
  modelCalls: number;
  unpricedCalls: number;
}

/** Today's recorded spend (UTC day). */
export function UsageToday({
  today,
  className,
}: {
  today: UsageTodayData;
  className?: string;
}) {
  const t = useTranslations("usage");
  const format = useUsageFormat();
  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>{t("today.title")}</WidgetTitle>
        <WidgetDescription>
          {t("chart.calls", { count: today.modelCalls })}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            {t("table.cost")}
          </span>
          <p className="text-3xl font-semibold tracking-tight text-foreground">
            {format.cost(today.spentNanoUsd)}
          </p>
        </div>
        {today.unpricedCalls > 0 ? (
          <UnpricedNote count={today.unpricedCalls} />
        ) : null}
      </WidgetContent>
    </Widget>
  );
}

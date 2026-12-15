import { cn } from "cn";
import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import type { Delta, DeltaTone } from "./admin-format";
import { useAdminFormat } from "./use-admin-format";

/*
 * A headline figure of the overview: a label, the number (tabular, never
 * truncated: it wraps before it clips), how it moved against the previous
 * period, and a line of context. The delta is colored by meaning, not by
 * sign: more sign-ups is good, more failures is not (`goodWhen`).
 */

const TONE_ICON: Record<DeltaTone, typeof MinusIcon | null> = {
  up: ArrowUpRightIcon,
  down: ArrowDownRightIcon,
  flat: MinusIcon,
  new: null,
};

function deltaIsGood(
  tone: DeltaTone,
  goodWhen: "up" | "down" | "none",
): boolean | null {
  if (goodWhen === "none" || tone === "flat") {
    return null;
  }
  if (tone === "new") {
    return goodWhen === "up";
  }
  return tone === goodWhen;
}

function spokenDelta(
  delta: Delta,
  period: string,
  t: ReturnType<typeof useTranslations<"admin.stat">>,
): string {
  if (delta.tone === "flat") {
    return t("unchanged", { period });
  }
  if (delta.tone === "new") {
    return t("noneIn", { period });
  }
  if (delta.times !== undefined) {
    return delta.capped
      ? t("moreThanTimes", { times: delta.times, period })
      : t("times", { times: delta.times, period });
  }
  return delta.tone === "up"
    ? t("up", { amount: delta.amount ?? "", period })
    : t("down", { amount: delta.amount ?? "", period });
}

export function AdminDelta({
  current,
  previous,
  goodWhen = "up",
  period,
  className,
}: {
  current: number;
  previous: number;
  /** Which direction is good news (colored green); `none`: neutral. */
  goodWhen?: "up" | "down" | "none";
  /** For screen readers: "than the previous 7 days". */
  period: string;
  className?: string;
}) {
  const t = useTranslations("admin.stat");
  const format = useAdminFormat();
  const delta = format.delta(current, previous);
  const { label, tone } = delta;
  const Icon = TONE_ICON[tone];
  const good = deltaIsGood(tone, goodWhen);
  const spoken = spokenDelta(delta, period, t);
  return (
    <span
      data-slot="admin-delta"
      data-tone={tone}
      title={spoken}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-0.5 rounded-lg px-1.5 font-medium text-xs tabular-nums",
        good === null && "bg-default text-muted-foreground",
        good === true && "bg-success-soft text-success-soft-foreground",
        good === false && "bg-danger-soft text-danger-soft-foreground",
        className,
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3" /> : null}
      <span aria-hidden>{label}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

export function AdminStat({
  label,
  value,
  delta,
  footer,
  tone = "default",
  className,
  children,
}: {
  label: string;
  /** Colors the figure when it needs attention. */
  tone?: "default" | "warning" | "danger";
  /** Already formatted. */
  value: ReactNode;
  delta?: ReactNode;
  /** One line of context under the figure. */
  footer?: ReactNode;
  className?: string;
  /** Extra content (a meter) between the figure and the footer. */
  children?: ReactNode;
}) {
  return (
    <Widget className={cn("min-w-0", className)} data-slot="admin-stat">
      <WidgetHeader>
        <WidgetTitle className="truncate font-medium text-muted-foreground">
          {label}
        </WidgetTitle>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-2 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            data-tone={tone}
            className="font-semibold text-2xl text-foreground tabular-nums tracking-tight [overflow-wrap:anywhere] data-[tone=danger]:text-danger-soft-foreground data-[tone=warning]:text-warning-soft-foreground sm:text-3xl"
          >
            {value}
          </span>
          {delta}
        </div>
        {children}
        {footer ? (
          <p className="text-pretty text-muted-foreground text-xs tabular-nums">
            {footer}
          </p>
        ) : null}
      </WidgetContent>
    </Widget>
  );
}

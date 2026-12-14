import { cn } from "cn";
import { CircleAlertIcon, CircleCheckIcon, OctagonXIcon } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { formatCost } from "@/lib/ai/pricing/format";
import { UnpricedNote } from "./usage-unpriced-note";

/** From this share of the cap on, the meter warns. */
const NEAR_CAP_SHARE = 0.8;

export interface UsageTodayData {
  spentNanoUsd: number;
  capNanoUsd: number;
  modelCalls: number;
  unpricedCalls: number;
}

type CapState = "ok" | "near" | "reached";

function capState(spent: number, cap: number): CapState {
  // Same rule as the check before each run (`isOverSpendCap`).
  if (spent >= cap) {
    return "reached";
  }
  return spent >= cap * NEAR_CAP_SHARE ? "near" : "ok";
}

const STATE = {
  ok: {
    color: "primary",
    icon: CircleCheckIcon,
    tone: "text-muted-foreground",
  },
  near: {
    color: "warning",
    icon: CircleAlertIcon,
    tone: "text-warning-soft-foreground",
  },
  reached: {
    color: "danger",
    icon: OctagonXIcon,
    tone: "text-danger-soft-foreground",
  },
} as const;

/**
 * Today's recorded spend against the daily cap (UTC day), as a meter with
 * a status line: plenty left, close to the limit, or at it.
 */
export function UsageToday({
  today,
  className,
}: {
  today: UsageTodayData;
  className?: string;
}) {
  const { spentNanoUsd: spent, capNanoUsd: cap } = today;
  const state = capState(spent, cap);
  const { color, icon: Icon, tone } = STATE[state];
  const percent = cap > 0 ? Math.min(100, (spent / cap) * 100) : 100;
  const left = formatCost(Math.max(0, cap - spent));
  const message = {
    ok: `${left} left today.`,
    near: `Close to the daily limit: ${left} left today.`,
    reached: "Daily limit reached. New messages are paused until 00:00 UTC.",
  }[state];

  return (
    <Widget className={className}>
      <WidgetHeader>
        <WidgetTitle>Today</WidgetTitle>
        <WidgetDescription>Resets 00:00 UTC</WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            Spent of daily limit
          </span>
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-3xl font-semibold tracking-tight text-foreground">
              {formatCost(spent)}
            </span>
            <span className="text-sm text-muted-foreground">
              of {formatCost(cap)}
            </span>
          </p>
        </div>
        <Progress
          value={percent}
          color={color}
          aria-label="Today's spend against the daily limit"
          aria-valuetext={`${formatCost(spent)} of ${formatCost(cap)}`}
        />
        <p className={cn("flex items-start gap-1.5 text-sm", tone)}>
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{message}</span>
        </p>
        {today.unpricedCalls > 0 ? (
          <UnpricedNote count={today.unpricedCalls} />
        ) : null}
      </WidgetContent>
    </Widget>
  );
}

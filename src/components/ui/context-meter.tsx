"use client";

import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  formatCompactTokenCount,
  formatTokenCount,
} from "@/components/ui/message-usage";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// Context meter: a tiny ring for the composer toolbar showing how much of the
// model's context window the conversation fills. A 16px ring (2px stroke) on
// a `foreground/15` track in a 32px ghost icon button; the arc is muted until
// `warnAt` (80%), `warning` from there and `danger` from `dangerAt` (95%).
// From the warning state the percentage shows beside the ring in 12px
// tabular figures so the change isn't carried by color alone. The arc eases
// over 300ms (ease-out-quint) as the count grows. The tooltip gives the exact
// figures; the button's accessible name carries them too, for touch and
// screen readers.
//
//   <ContextMeter used={42180} limit={200000} />

type ContextMeterLevel = "normal" | "warning" | "danger";

function levelFor(ratio: number, warnAt: number, dangerAt: number) {
  if (ratio >= dangerAt) return "danger";
  if (ratio >= warnAt) return "warning";
  return "normal";
}

function percentLabel(ratio: number) {
  const percent = ratio * 100;
  if (percent > 0 && percent < 1) return "<1%";
  if (percent > 99 && percent < 100) return "99%";
  return `${Math.round(percent)}%`;
}

const RADIUS = 6;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// The ring alone, for other surfaces. `value` is 0–1.
function ContextMeterRing({
  value,
  className,
  ...props
}: ComponentProps<"svg"> & { value: number }) {
  const clamped = Math.min(Math.max(value, 0), 1);
  return (
    <svg
      data-slot="context-meter-ring"
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn("size-4 shrink-0 -rotate-90", className)}
      {...props}
    >
      <circle
        cx="8"
        cy="8"
        r={RADIUS}
        fill="none"
        strokeWidth="2"
        className="stroke-foreground/15"
      />
      <circle
        cx="8"
        cy="8"
        r={RADIUS}
        fill="none"
        strokeWidth="2"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - clamped)}
        // A sliver under 1% would draw as a dot; hide it until it's visible.
        opacity={clamped < 0.01 ? 0 : 1}
        className="stroke-current [transition:stroke-dashoffset_300ms_var(--ease-out-quint),opacity_150ms_var(--ease-out)] motion-reduce:transition-none"
      />
    </svg>
  );
}

function ContextMeter({
  used,
  limit,
  warnAt = 0.8,
  dangerAt = 0.95,
  label = "Context",
  details,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  /** Tokens the conversation uses now. */
  used: number;
  /** The model's context window, in tokens. */
  limit: number;
  /** Ratio where the warning state starts. */
  warnAt?: number;
  /** Ratio where the danger state starts. */
  dangerAt?: number;
  /** First word of the tooltip and accessible name. */
  label?: string;
  /** Extra tooltip content under the figures (a hint, a model name). */
  details?: ReactNode;
}) {
  const known = limit > 0;
  const ratio = known ? Math.max(used, 0) / limit : 0;
  const level: ContextMeterLevel = levelFor(ratio, warnAt, dangerAt);
  const percent = known ? percentLabel(ratio) : "Unknown";
  const left = Math.max(limit - used, 0);
  const figures = known
    ? `${formatTokenCount(used)} of ${formatTokenCount(limit)} tokens`
    : `${formatTokenCount(used)} tokens`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            data-slot="context-meter"
            data-level={level}
            variant="ghost"
            size="icon-sm"
            aria-label={
              known
                ? `${label}: ${percent} used, ${figures}`
                : `${label}: ${figures} used, limit unknown`
            }
            className={cn(
              "gap-1.5 text-muted-foreground tabular-nums hover:text-foreground data-[level=danger]:w-auto data-[level=danger]:px-2 data-[level=danger]:text-danger data-[level=warning]:w-auto data-[level=warning]:px-2 data-[level=warning]:text-warning",
              className,
            )}
            {...props}
          />
        }
      >
        <ContextMeterRing value={ratio} />
        {level === "normal" ? null : (
          <span aria-hidden="true" className="text-xs font-medium">
            {percent}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-0.5">
        <span className="font-medium text-foreground">
          {known ? `${label} · ${percent} used` : label}
        </span>
        <span className="text-muted-foreground tabular-nums">{figures}</span>
        <span className="text-muted-foreground tabular-nums">
          {!known
            ? "Limit unknown"
            : left === 0
              ? "The window is full"
              : `${formatCompactTokenCount(left)} left`}
        </span>
        {details ? (
          <span className="pt-1 text-muted-foreground">{details}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

export { ContextMeter, type ContextMeterLevel, ContextMeterRing };

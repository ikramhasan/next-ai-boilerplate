"use client";

import { Meter as MeterPrimitive } from "@base-ui/react/meter";
import { cn } from "cn";
import {
  CoinsIcon,
  InfinityIcon,
  type LucideIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ContextMeterRing } from "@/components/ui/context-meter";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { intlLocale } from "@/i18n/config";
import {
  type CreditMeterBalance,
  type CreditMeterLevel,
  type CreditMeterReading,
  readCreditMeter,
} from "@/lib/credits/meter-state";

// Credit meter: the plan and how much of its credits is used, for the foot
// of the sidebar. A 16px-radius surface card (12px padding, `shadow-surface`)
// with three fixed-height rows, so no state changes its size:
//
//   Free plan                    180 left     14px medium name, 12px status
//   ████████████░░░░░░░░                      6px bar on the `default` track
//   320 of 500 credits used        Upgrade    12px muted tabular figures,
//                                             and an optional `action` link
//
// The fill is `primary`, `warning` from 80% used, `danger` when nothing is
// left. Those states also say so in words with an icon ("Running low",
// "Out of credits", "No credits"), never by colour alone. An overdrawn
// balance clamps the bar at 100%. An account that is metered but never
// limited (`unlimited`, admins) shows no bar and no limit: "Not limited"
// and the credits used. The bar eases its width over 300ms
// (ease-out-quint) when the balance changes; never on first paint (the
// server renders the final width) and not with reduced motion.
//
// `CreditMeterCompact` is the same reading as a 16px ring in a 36px ghost
// button for the collapsed icon rail, with everything in its tooltip and
// accessible name. Figures are credits only (`formatCredits` in the page's
// locale); the words are the `shell.creditMeter` messages.
//
//   <CreditMeter plan="Free" grantedMicros={…} usedMicros={…} remainingMicros={…} />
//   <CreditMeterCompact … onClick={expandSidebar} />

type CreditMeterProps = CreditMeterBalance & {
  /** The plan's display name ("Free"); "plan" is added. */
  plan: string;
  /** Metered but never limited (admins): no bar, no limit. */
  unlimited?: boolean;
};

const STATUS_ICON: Partial<Record<CreditMeterLevel, LucideIcon>> = {
  low: TriangleAlertIcon,
  exhausted: CoinsIcon,
  empty: CoinsIcon,
  unlimited: InfinityIcon,
};

const TONE: Record<CreditMeterLevel, string> = {
  normal: "text-muted-foreground",
  low: "text-warning",
  exhausted: "text-danger",
  empty: "text-danger",
  unlimited: "text-muted-foreground",
};

const FILL: Record<CreditMeterLevel, string> = {
  normal: "bg-primary",
  low: "bg-warning",
  exhausted: "bg-danger",
  empty: "bg-danger",
  unlimited: "bg-primary",
};

function useReading(
  { grantedMicros, usedMicros, remainingMicros, unlimited }: CreditMeterProps,
  linkChars = 0,
): CreditMeterReading {
  const t = useTranslations("shell.creditMeter");
  const locale = useLocale();
  return readCreditMeter(
    { grantedMicros, usedMicros, remainingMicros },
    { unlimited, locale, t, linkChars },
  );
}

function CreditMeterStatus({ reading }: { reading: CreditMeterReading }) {
  const Icon = STATUS_ICON[reading.level];
  return (
    <span
      data-slot="credit-meter-status"
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap tabular-nums",
        TONE[reading.level],
      )}
    >
      {Icon ? <Icon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
      {reading.status}
    </span>
  );
}

function CreditMeter({
  plan,
  grantedMicros,
  usedMicros,
  remainingMicros,
  unlimited,
  action,
  actionLabel,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> &
  CreditMeterProps & {
    /** A link at the end of the figures line ("Upgrade"); the card keeps its size. */
    action?: ReactNode;
    /**
     * The link's text, so the figures beside it are shortened when both
     * would not fit. Without it a link counts as one as long as "Upgrade".
     */
    actionLabel?: string;
  }) {
  const t = useTranslations("shell.creditMeter");
  const locale = useLocale();
  const reading = useReading(
    { plan, grantedMicros, usedMicros, remainingMicros, unlimited },
    action ? (actionLabel ?? "Upgrade").length : 0,
  );
  const percent = Math.round(reading.ratio * 1000) / 10;
  return (
    <div
      data-slot="credit-meter"
      data-level={reading.level}
      className={cn(
        "flex flex-col gap-2 rounded-2xl bg-surface p-3 text-surface-foreground shadow-surface",
        className,
      )}
      {...props}
    >
      <div className="flex h-5 min-w-0 items-center justify-between gap-3">
        <span
          className="min-w-0 truncate text-sm font-medium"
          title={t("plan", { plan })}
        >
          {t("plan", { plan })}
        </span>
        <CreditMeterStatus reading={reading} />
      </div>
      {reading.level === "unlimited" ? (
        // Same height as the bar, so the card keeps its size.
        <div aria-hidden="true" className="h-1.5" />
      ) : (
        <MeterPrimitive.Root
          value={percent}
          locale={intlLocale(locale)}
          aria-label={t("barLabel")}
          getAriaValueText={() => reading.summary}
          className="block"
        >
          <MeterPrimitive.Track className="relative h-1.5 w-full overflow-hidden rounded-full bg-default">
            <MeterPrimitive.Indicator
              className={cn(
                "absolute top-0 h-full rounded-full [transition:width_300ms_var(--ease-out-quint),background-color_150ms_var(--ease-out)] motion-reduce:transition-none",
                FILL[reading.level],
              )}
            />
          </MeterPrimitive.Track>
        </MeterPrimitive.Root>
      )}
      <div className="flex h-4 items-center justify-between gap-3 text-xs leading-4">
        <p className="min-w-0 truncate text-muted-foreground tabular-nums">
          {reading.figures}
        </p>
        {action ? <span className="shrink-0">{action}</span> : null}
      </div>
    </div>
  );
}

const RING_TONE: Record<CreditMeterLevel, string> = {
  normal: "text-primary",
  low: "text-warning",
  exhausted: "text-danger",
  empty: "text-danger",
  unlimited: "text-muted-foreground",
};

function CreditMeterCompact({
  plan,
  grantedMicros,
  usedMicros,
  remainingMicros,
  unlimited,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & CreditMeterProps) {
  const t = useTranslations("shell.creditMeter");
  const reading = useReading({
    plan,
    grantedMicros,
    usedMicros,
    remainingMicros,
    unlimited,
  });
  const Icon = STATUS_ICON[reading.level];
  return (
    <Tooltip>
      <TooltipTrigger
        delay={0}
        render={
          <Button
            data-slot="credit-meter-compact"
            data-level={reading.level}
            variant="ghost"
            size="icon"
            aria-label={t("compactLabel", { plan, summary: reading.summary })}
            className={cn(RING_TONE[reading.level], className)}
            {...props}
          />
        }
      >
        {reading.level === "unlimited" ? (
          <InfinityIcon aria-hidden="true" className="size-4" />
        ) : (
          // The ring is a little larger than the context meter's: it stands
          // alone in the rail.
          <ContextMeterRing value={reading.ratio} className="size-[18px]" />
        )}
      </TooltipTrigger>
      <TooltipContent
        side="right"
        className="min-w-44 flex-col items-start gap-0.5"
      >
        <span className="font-medium">{t("plan", { plan })}</span>
        <span
          className={cn(
            "flex items-center gap-1 tabular-nums",
            reading.level === "normal" || reading.level === "unlimited"
              ? "text-muted-foreground"
              : TONE[reading.level],
          )}
        >
          {Icon ? <Icon aria-hidden="true" className="size-3.5" /> : null}
          {reading.status}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {reading.figures}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}

/** The card while the balance loads: the same size, so nothing moves. */
function CreditMeterSkeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="credit-meter-skeleton"
      aria-hidden="true"
      className={cn(
        "flex flex-col gap-2 rounded-2xl bg-surface p-3 shadow-surface",
        className,
      )}
      {...props}
    >
      <div className="flex h-5 items-center justify-between gap-3">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-3 w-14" />
      </div>
      <Skeleton className="h-1.5 w-full rounded-full" />
      <div className="flex h-4 items-center">
        <Skeleton className="h-3 w-36" />
      </div>
    </div>
  );
}

/** The compact ring while the balance loads: the button's size. */
function CreditMeterCompactSkeleton({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="credit-meter-compact-skeleton"
      aria-hidden="true"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center md:size-9",
        className,
      )}
      {...props}
    >
      <Skeleton className="size-[18px] rounded-full" />
    </div>
  );
}

export {
  CreditMeter,
  CreditMeterCompact,
  CreditMeterCompactSkeleton,
  CreditMeterSkeleton,
};

"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  formatCompactTokenCount,
  formatTokenCount,
} from "@/components/ui/message-usage";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { intlLocale, type Locale } from "@/i18n/config";

// Context meter: a tiny ring for the composer toolbar showing how much of the
// model's context window the conversation fills. A 16px ring (2px stroke) on
// a `foreground/15` track in a 32px ghost icon button; the arc is muted until
// `warnAt` (80%), `warning` from there and `danger` from `dangerAt` (95%).
// From the warning state the percentage shows beside the ring in 12px
// tabular figures so the change isn't carried by color alone. The arc eases
// over 300ms (ease-out-quint) as the count grows. A popover gives the exact
// figures, on hover and on press (touch, keyboard), and holds "Compact now"
// when the conversation can be summarized (`onCompact`); the button's
// accessible name carries the figures too.
//
// Two modes: token figures (`used` and `limit`, for admins) or a whole
// percentage only (`percent`, for everyone else: no token count anywhere in
// the popover, the accessible name or the DOM).
//
//   <ContextMeter used={42180} limit={200000} />
//   <ContextMeter percent={21} onCompact={compact} />

type ContextMeterLevel = "normal" | "warning" | "danger";

function levelFor(ratio: number, warnAt: number, dangerAt: number) {
  if (ratio >= dangerAt) return "danger";
  if (ratio >= warnAt) return "warning";
  return "normal";
}

const percentFormats = new Map<Locale, Intl.NumberFormat>();

/** A whole percentage, 0-100, as "42%" in the page's locale. */
function formatPercent(whole: number, locale: Locale) {
  let format = percentFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale), {
      style: "percent",
      maximumFractionDigits: 0,
    });
    percentFormats.set(locale, format);
  }
  return format.format(whole / 100);
}

function percentLabel(ratio: number, locale: Locale) {
  const percent = ratio * 100;
  if (percent > 0 && percent < 1) return `<${formatPercent(1, locale)}`;
  if (percent > 99 && percent < 100) return formatPercent(99, locale);
  return formatPercent(Math.round(percent), locale);
}

type ContextMeterTranslator = ReturnType<
  typeof useTranslations<"ui.contextMeter">
>;

// Token figures are shown to admins only, so their words are admin text
// (`usage`, which only admins' pages carry).
type TokenFiguresTranslator = ReturnType<
  typeof useTranslations<"usage.contextMeter">
>;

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

type ContextMeterFigures =
  | {
      /** Tokens the conversation uses now. */
      used: number;
      /** The model's context window, in tokens. */
      limit: number;
      percent?: never;
    }
  | {
      /** How full the window is, as a whole percentage (0-100). */
      percent: number;
      used?: never;
      limit?: never;
    };

interface ContextMeterReading {
  known: boolean;
  ratio: number;
  percent: string;
  /** Second popover line (token figures), absent in percent mode. */
  figures?: string;
  /** Third popover line: what is left. */
  left: string;
  ariaLabel: string;
}

function readTokens(
  used: number,
  limit: number,
  label: string,
  locale: Locale,
  t: ContextMeterTranslator,
  tFigures: TokenFiguresTranslator,
) {
  const known = limit > 0;
  const ratio = known ? Math.max(used, 0) / limit : 0;
  const percent = known ? percentLabel(ratio, locale) : t("unknown");
  const remaining = Math.max(limit - used, 0);
  const figures = known
    ? tFigures("figures", {
        used: formatTokenCount(used, locale),
        limit: formatTokenCount(limit, locale),
      })
    : tFigures("figuresNoLimit", { used: formatTokenCount(used, locale) });
  return {
    known,
    ratio,
    percent,
    figures,
    left: !known
      ? t("limitUnknown")
      : remaining === 0
        ? t("full")
        : t("left", { amount: formatCompactTokenCount(remaining, locale) }),
    ariaLabel: known
      ? t("ariaLabel", { label, percent, figures })
      : t("ariaLabelNoLimit", { label, figures }),
  } satisfies ContextMeterReading;
}

function readPercent(
  value: number,
  label: string,
  locale: Locale,
  t: ContextMeterTranslator,
) {
  const whole = Number.isFinite(value)
    ? Math.min(Math.max(Math.round(value), 0), 100)
    : 0;
  const percent = formatPercent(whole, locale);
  return {
    known: true,
    ratio: whole / 100,
    percent,
    left:
      whole >= 100
        ? t("full")
        : t("left", { amount: formatPercent(100 - whole, locale) }),
    ariaLabel: t("ariaLabelPercent", { label, percent }),
  } satisfies ContextMeterReading;
}

function ContextMeter({
  used,
  limit,
  percent: percentValue,
  warnAt = 0.8,
  dangerAt = 0.95,
  label: labelProp,
  details,
  onCompact,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> &
  ContextMeterFigures & {
    /** Ratio where the warning state starts. */
    warnAt?: number;
    /** Ratio where the danger state starts. */
    dangerAt?: number;
    /** First word of the popover and accessible name. */
    label?: string;
    /** Extra popover content under the figures (a hint, a model name). */
    details?: ReactNode;
    /** Offers "Compact now"; pressing it closes the popover. */
    onCompact?: () => void;
  }) {
  const [open, setOpen] = useState(false);
  // Hovering opened it: a press then keeps it open instead of closing it.
  const [hovered, setHovered] = useState(false);
  const locale = useLocale();
  const t = useTranslations("ui.contextMeter");
  const tFigures = useTranslations("usage.contextMeter");
  const label = labelProp ?? t("label");
  const reading: ContextMeterReading =
    percentValue === undefined
      ? readTokens(used, limit, label, locale, t, tFigures)
      : readPercent(percentValue, label, locale, t);
  const { known, ratio, percent } = reading;
  const level: ContextMeterLevel = levelFor(ratio, warnAt, dangerAt);

  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (!next && hovered && details.reason === "trigger-press") {
          details.cancel();
          setHovered(false);
          return;
        }
        setHovered(next && details.reason === "trigger-hover");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        openOnHover
        delay={0}
        // Long enough to cross the gap to the button.
        closeDelay={150}
        render={
          <Button
            data-slot="context-meter"
            data-level={level}
            variant="ghost"
            size="icon-sm"
            aria-label={reading.ariaLabel}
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
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={4}
        className="w-auto max-w-xs min-w-36 gap-0.5 rounded-2xl p-3 text-xs"
      >
        <PopoverTitle className="text-foreground">
          {known ? t("heading", { label, percent }) : label}
        </PopoverTitle>
        {reading.figures ? (
          <span className="text-muted-foreground tabular-nums">
            {reading.figures}
          </span>
        ) : null}
        <span className="text-muted-foreground tabular-nums">
          {reading.left}
        </span>
        {details ? (
          <span className="pt-1 text-muted-foreground">{details}</span>
        ) : null}
        {onCompact ? (
          <Button
            variant="tertiary"
            size="xs"
            className="mt-2 w-full"
            onClick={() => {
              setOpen(false);
              onCompact();
            }}
          >
            {t("compact")}
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export { ContextMeter, type ContextMeterLevel, ContextMeterRing };

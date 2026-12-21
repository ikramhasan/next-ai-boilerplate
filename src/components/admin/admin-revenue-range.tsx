"use client";

import { cn } from "cn";
import { CalendarIcon, CheckIcon, ChevronDownIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUsageRangeTransition } from "@/components/usage/usage-range-control";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  REVENUE_PRESETS,
  REVENUE_RANGE_KEYS,
  type RevenuePreset,
  type RevenueRange,
  revenueRangeToParams,
} from "@/lib/admin/filters";
import { useAdminFormat } from "./use-admin-format";
import { useAdminUrl } from "./use-admin-url";

/*
 * The revenue page's date range, as dashboards do it: a button naming the
 * range, opening the presets beside a calendar. A preset applies at once;
 * on the calendar the first click starts a range and the second ends it.
 * The range lives in the URL (`parseRevenueRange`); while the next one
 * loads, the figures stay on screen, dimmed (`UsageRangeBody`).
 */

/** A calendar day (local midnight, as the calendar gives it) as `YYYY-MM-DD`. */
function keyOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** A `YYYY-MM-DD` day as the calendar's local midnight. */
function dateOf(key: string): Date {
  const [year = 1970, month = 1, day = 1] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function AdminRevenueRange({
  range,
  firstDay,
  lastDay,
}: {
  range: RevenueRange;
  /** The range as resolved, inclusive UTC days (what a preset covers). */
  firstDay: string;
  lastDay: string;
}) {
  const t = useTranslations("admin.revenue.range");
  const format = useAdminFormat();
  const router = useAppRouter();
  const { hrefWith } = useAdminUrl(REVENUE_RANGE_KEYS);
  const [, ownStart] = useTransition();
  const start = useUsageRangeTransition()?.start ?? ownStart;
  const [open, setOpen] = useState(false);
  // A range being picked: its first day, until the second click.
  const [draft, setDraft] = useState<DateRange | undefined>(undefined);
  const preset = "preset" in range ? range.preset : null;
  const label = preset
    ? t(`presets.${preset}`)
    : format.dayRange(firstDay, lastDay);

  function apply(next: RevenueRange) {
    setOpen(false);
    setDraft(undefined);
    const href = hrefWith(revenueRangeToParams(next));
    // In the page's range transition: its figures dim until the next ones.
    start(() => {
      router.replace(href, { scroll: false });
    });
  }

  function pickDay(day: Date) {
    if (!draft?.from) {
      setDraft({ from: day, to: undefined });
      return;
    }
    const [from, to] = day < draft.from ? [day, draft.from] : [draft.from, day];
    apply({ from: keyOf(from), to: keyOf(to) });
  }

  // Ranges are UTC days: today is today in UTC, wherever the admin is.
  const today = dateOf(new Date().toISOString().slice(0, 10));
  const selected: DateRange = draft ?? {
    from: dateOf(firstDay),
    to: dateOf(lastDay),
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDraft(undefined);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="tertiary"
            size="sm"
            aria-label={t("label", { range: label })}
            className="tabular-nums"
          />
        }
      >
        <CalendarIcon aria-hidden />
        <span className="truncate">{label}</span>
        <ChevronDownIcon aria-hidden className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto max-w-[calc(100vw-2rem)] flex-col gap-2 p-2 sm:flex-row"
      >
        <ul className="flex flex-col gap-0.5 sm:w-40">
          {REVENUE_PRESETS.map((value: RevenuePreset) => (
            <li key={value}>
              <button
                type="button"
                aria-pressed={preset === value}
                onClick={() => apply({ preset: value })}
                className={cn(
                  "flex h-9 w-full items-center justify-between gap-2 rounded-xl px-3 text-start text-sm outline-none transition-colors duration-150",
                  "hover:bg-default focus-visible:focus-ring",
                  preset === value && "font-medium",
                )}
              >
                {t(`presets.${value}`)}
                {preset === value ? (
                  <CheckIcon aria-hidden className="size-4 text-primary" />
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        <Calendar
          mode="range"
          selected={selected}
          onSelect={(_, day) => pickDay(day)}
          defaultMonth={dateOf(draft?.from ? keyOf(draft.from) : lastDay)}
          disabled={{ after: today }}
          className="self-center"
        />
      </PopoverContent>
    </Popover>
  );
}

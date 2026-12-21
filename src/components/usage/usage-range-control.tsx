"use client";

import { cn } from "cn";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  type TransitionStartFunction,
  use,
  useTransition,
} from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AppHref } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  DEFAULT_USAGE_RANGE,
  USAGE_RANGES,
  type UsageRange,
} from "./usage-range";

/*
 * The range switch writes `?range=` and lets the server render the new
 * range. While it loads, the page keeps the previous numbers on screen,
 * dimmed, instead of flashing a skeleton (`UsageRangeBody`).
 */

const RangeTransition = createContext<{
  pending: boolean;
  start: TransitionStartFunction;
} | null>(null);

/** Shares the range switch's pending state with `UsageRangeBody`. */
export function UsageRangeProvider({ children }: { children: ReactNode }) {
  const [pending, start] = useTransition();
  return (
    <RangeTransition value={{ pending, start }}>{children}</RangeTransition>
  );
}

/**
 * The shared range transition, for another range control on a page that
 * uses `UsageRangeProvider` and `UsageRangeBody` (the admin revenue page).
 */
export function useUsageRangeTransition() {
  return use(RangeTransition);
}

/** The figures a range switch replaces: dimmed while the next range loads. */
export function UsageRangeBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const pending = use(RangeTransition)?.pending ?? false;
  return (
    <div
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      className={cn(
        "transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function UsageRangeControl({
  value,
  className,
}: {
  value: UsageRange;
  className?: string;
}) {
  const t = useTranslations("usage.range");
  const router = useAppRouter();
  const pathname = usePathname();
  const shared = use(RangeTransition);
  const [ownPending, ownStart] = useTransition();
  const start = shared?.start ?? ownStart;
  const pending = shared?.pending ?? ownPending;

  function select(next: UsageRange) {
    if (next === value) {
      return;
    }
    // Keep any other query parameters (the storyboard's `story`, say).
    const params = new URLSearchParams(window.location.search);
    if (next === DEFAULT_USAGE_RANGE) {
      params.delete("range");
    } else {
      params.set("range", next);
    }
    const query = params.toString();
    start(() => {
      router.replace((query ? `${pathname}?${query}` : pathname) as AppHref, {
        scroll: false,
      });
    });
  }

  return (
    <ToggleGroup
      aria-label={t("label")}
      size="sm"
      value={[value]}
      onValueChange={(values: unknown[]) => {
        const next = USAGE_RANGES.find((range) => values.includes(range.value));
        if (next) {
          select(next.value);
        }
      }}
      data-pending={pending || undefined}
      className={cn("rounded-3xl bg-default", className)}
    >
      {USAGE_RANGES.map((range) => (
        <ToggleGroupItem
          key={range.value}
          value={range.value}
          aria-label={t("last", { days: range.days })}
          className="px-3 tabular-nums"
        >
          {t("days", { days: range.days })}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

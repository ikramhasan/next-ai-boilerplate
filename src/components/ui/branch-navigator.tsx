"use client";

import { cn } from "cn";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { intlLocale } from "@/i18n/config";

// Branch navigator: the "‹ 2/3 ›" control for flipping between regenerated
// versions of a reply. It sits in the message footer beside the actions: two
// 32px ghost icon buttons (36px on touch) around a 12px tabular "2/3" whose
// width is reserved for two digits a side, so it never changes width as you
// flip or as versions are added (up to 99). The ends disable. As a `group`
// it takes ArrowLeft / ArrowRight (and Home / End) while focus is inside, and
// a polite live region announces "Version 2 of 3" when the position changes. Nothing animates: flipping is a
// high-frequency action and the reply itself swapping is the feedback.
//
//   <BranchNavigator index={1} count={3} onIndexChange={setIndex} />
//
// `index` is zero-based; the label is one-based.

function BranchNavigator({
  index,
  count,
  onIndexChange,
  label,
  className,
  onKeyDown,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  /** Zero-based position of the visible version. */
  index: number;
  /** How many versions there are. Renders nothing below 2. */
  count: number;
  onIndexChange: (index: number) => void;
  /** Accessible name of the group. */
  label?: string;
}) {
  const t = useTranslations("ui.branchNavigator");
  const locale = useLocale();
  if (count < 2) return null;

  const current = Math.min(Math.max(index, 0), count - 1);
  const atStart = current === 0;
  const atEnd = current === count - 1;
  const go = (next: number) => {
    const clamped = Math.min(Math.max(next, 0), count - 1);
    if (clamped !== current) onIndexChange(clamped);
  };
  // Reserve the widest label, at least two digits a side ("00/00"), so the
  // control keeps its width while you flip and as versions are added.
  const digits = Math.max(String(count).length, 2);
  const tag = intlLocale(locale);
  const zeros = new Intl.NumberFormat(tag, {
    minimumIntegerDigits: digits,
    useGrouping: false,
  }).format(0);
  const widest = `${zeros}/${zeros}`;
  const integer = new Intl.NumberFormat(tag, { useGrouping: false });

  return (
    <div
      role="group"
      aria-label={label ?? t("label")}
      data-slot="branch-navigator"
      className={cn(
        "flex items-center text-muted-foreground rtl:[&_svg]:-scale-x-100",
        className,
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        // In right-to-left text the arrows swap, like the chevrons.
        const step =
          getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
        const keys: Record<string, number> = {
          ArrowLeft: current - step,
          ArrowRight: current + step,
          Home: 0,
          End: count - 1,
        };
        const target = keys[event.key];
        if (target === undefined) return;
        event.preventDefault();
        go(target);
      }}
      {...props}
    >
      <Button
        data-slot="branch-navigator-previous"
        variant="ghost"
        size="icon-sm"
        aria-label={t("previous")}
        disabled={atStart}
        focusableWhenDisabled
        onClick={() => go(current - 1)}
        className="text-muted-foreground hover:text-foreground"
      >
        <ChevronLeftIcon />
      </Button>
      <span
        data-slot="branch-navigator-position"
        className="grid px-0.5 text-center text-xs font-medium tabular-nums select-none"
      >
        <span aria-hidden="true" className="invisible col-start-1 row-start-1">
          {widest}
        </span>
        <span aria-hidden="true" className="col-start-1 row-start-1">
          {integer.format(current + 1)}/{integer.format(count)}
        </span>
      </span>
      <Button
        data-slot="branch-navigator-next"
        variant="ghost"
        size="icon-sm"
        aria-label={t("next")}
        disabled={atEnd}
        focusableWhenDisabled
        onClick={() => go(current + 1)}
        className="text-muted-foreground hover:text-foreground"
      >
        <ChevronRightIcon />
      </Button>
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {t("position", { current: current + 1, count })}
      </span>
    </div>
  );
}

export { BranchNavigator };

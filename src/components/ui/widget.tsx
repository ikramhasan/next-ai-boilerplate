import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import type * as React from "react";

// HeroUI Pro Widget: a dashboard container for charts, tables and KPIs. The
// shell is surface-secondary with a 16px radius; the header row is 32px tall
// (min), 16px from the sides and 2px from the top, with a 14px semibold title
// and a 12px muted description or legend pushed to the far end. The content is
// a white (surface) inset 6px from the shell's sides and bottom (and top when
// there's no header), 12px radius, 16px padding, under HeroUI's widget shadow:
// a 3% black ring plus a 4% 1px drop, the same in both themes, so dark mode
// separates the two levels by color alone. Legend dots are 10px circles 6px
// from their 12px muted label, 12px between items. The footer is a 12px-gap
// row, 16px from the sides, 12px above and 16px below. No motion.

const contentShadow =
  "shadow-[0_0_0_1px_rgb(0_0_0/0.03),0_1px_2px_0_rgb(0_0_0/0.04)]";

function Widget({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "flex flex-col overflow-hidden rounded-2xl bg-surface-secondary text-surface-secondary-foreground",
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: "widget" },
  });
}

/** Title on the start side; description, legend or actions on the end side. */
function WidgetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="widget-header"
      className={cn(
        "mt-0.5 flex min-h-8 items-center justify-between gap-3 px-4",
        className,
      )}
      {...props}
    />
  );
}

function WidgetTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="widget-title"
      className={cn("text-sm font-semibold text-foreground", className)}
      {...props}
    />
  );
}

function WidgetDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="widget-description"
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

/** The elevated white area. Use `p-0` for edge-to-edge content. A table
 * with a visible header goes in the Widget itself: `<Table variant="widget">`. */
function WidgetContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="widget-content"
      className={cn(
        "mx-1.5 mb-1.5 min-w-0 flex-1 overflow-hidden rounded-xl bg-surface p-4 text-surface-foreground first:mt-1.5",
        contentShadow,
        className,
      )}
      {...props}
    />
  );
}

function WidgetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="widget-footer"
      className={cn("flex items-center gap-3 px-4 pt-3 pb-4", className)}
      {...props}
    />
  );
}

function WidgetLegend({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="widget-legend"
      className={cn("flex items-center gap-3", className)}
      {...props}
    />
  );
}

function WidgetLegendItem({
  className,
  color,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** CSS color of the dot, e.g. `"var(--primary)"`. */
  color: string;
}) {
  return (
    <div
      data-slot="widget-legend-item"
      className={cn("flex items-center gap-1.5", className)}
      {...props}
    >
      <span
        data-slot="widget-legend-item-dot"
        aria-hidden
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      <span
        data-slot="widget-legend-item-label"
        className="text-xs text-muted-foreground"
      >
        {children}
      </span>
    </div>
  );
}

export {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetFooter,
  WidgetHeader,
  WidgetLegend,
  WidgetLegendItem,
  WidgetTitle,
};

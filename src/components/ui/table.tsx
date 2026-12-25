"use client";

import { cn } from "cn";
import type * as React from "react";
import { HorizontalScroll } from "@/components/ui/horizontal-scroll";

// HeroUI Table. `primary` (default): a surface-secondary shell (20px radius,
// 4px sides and bottom) with the header on the shell and the body as a white
// card inside it. `secondary`: no shell; the header is a standalone rounded
// pill and rows are transparent with a divider under each. `widget`: for a
// table directly inside a Widget, in place of WidgetContent. The widget is the
// shell, so the header sits flat on it and the body is the inset card, with
// WidgetContent's margins and 12px radius.
// Backgrounds, dividers and corners live on the cells, not the rows: with
// `border-separate`, rows can't paint either.
function Table({
  className,
  variant = "primary",
  ...props
}: React.ComponentProps<"table"> & {
  variant?: "primary" | "secondary" | "widget";
}) {
  return (
    <div
      data-slot="table-container"
      data-variant={variant}
      className="group/table relative grid w-full has-[>[data-slot=table-scroll-container]:focus-visible]:focus-ring grid-cols-[minmax(0,1fr)] overflow-clip data-[variant=primary]:rounded-[min(32px,calc(var(--radius)*2.5))] data-[variant=primary]:bg-surface-secondary data-[variant=primary]:px-1 data-[variant=primary]:pb-1 data-[variant=widget]:mx-1.5 data-[variant=widget]:mb-1.5 data-[variant=widget]:w-auto data-[variant=widget]:rounded-b-xl"
    >
      {/* The ring is the container's: the cells would cover this one's. */}
      <HorizontalScroll
        data-slot="table-scroll-container"
        className="rounded-none focus-visible:ring-0"
      >
        <table
          data-slot="table"
          className={cn(
            "w-full caption-bottom border-separate border-spacing-0 text-sm group-data-[variant=primary]/table:overflow-clip",
            className,
          )}
          {...props}
        />
      </HorizontalScroll>
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        "group-data-[variant=primary]/table:bg-surface-secondary",
        className,
      )}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn(
        "group-data-[variant=primary]/table:[&>tr:first-child>td:first-child]:rounded-ss-[min(32px,var(--radius-2xl))] group-data-[variant=primary]/table:[&>tr:first-child>td:last-child]:rounded-se-[min(32px,var(--radius-2xl))] group-data-[variant=primary]/table:[&>tr:last-child>td:first-child]:rounded-es-[min(32px,var(--radius-2xl))] group-data-[variant=primary]/table:[&>tr:last-child>td:last-child]:rounded-ee-[min(32px,var(--radius-2xl))]",
        "group-data-[variant=widget]/table:[&>tr:first-child>td:first-child]:rounded-ss-xl group-data-[variant=widget]/table:[&>tr:first-child>td:last-child]:rounded-se-xl group-data-[variant=widget]/table:[&>tr:last-child>td:first-child]:rounded-es-xl group-data-[variant=widget]/table:[&>tr:last-child>td:last-child]:rounded-ee-xl group-data-[variant=widget]/table:[&>tr:last-child>td]:border-b-0",
        className,
      )}
      {...props}
    />
  );
}

// Sits below the body like HeroUI's Table.Footer: on the shell, not in a cell.
function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "text-sm text-foreground [&_td]:border-0 [&_td]:bg-transparent [&_td]:py-2.5 [&_th]:border-0 [&_th]:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

const rowFocus =
  "focus-visible:outline-none focus-visible:[&>*]:shadow-[inset_0_2px_0_0_var(--focus),inset_0_-2px_0_0_var(--focus)] focus-visible:[&>*:first-child]:rounded-s-lg focus-visible:[&>*:first-child]:shadow-[inset_2px_0_0_0_var(--focus),inset_0_2px_0_0_var(--focus),inset_0_-2px_0_0_var(--focus)] focus-visible:[&>*:last-child]:rounded-e-lg focus-visible:[&>*:last-child]:shadow-[inset_-2px_0_0_0_var(--focus),inset_0_2px_0_0_var(--focus),inset_0_-2px_0_0_var(--focus)]";

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "relative h-full hover:[&>td]:bg-surface/40 has-aria-expanded:[&>td]:bg-surface/40 aria-selected:[&>td]:bg-surface/10 data-selected:[&>td]:bg-surface/10 data-[state=selected]:[&>td]:bg-surface/10 has-[[data-slot=checkbox][data-checked]]:[&>td]:bg-surface/10 group-data-[variant=secondary]/table:hover:[&>td]:bg-default/50 group-data-[variant=secondary]/table:has-aria-expanded:[&>td]:bg-default/50 aria-disabled:status-disabled data-disabled:status-disabled",
        // Opaque, so a pinned column still covers what scrolls under it.
        "group-data-[variant=widget]/table:hover:[&>td]:bg-[color-mix(in_oklab,var(--surface)_60%,var(--surface-secondary))]",
        rowFocus,
        className,
      )}
      {...props}
    />
  );
}

const cellFocus =
  "focus-visible:rounded-lg focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] focus-visible:outline-none";

// Column header: small muted label with a short divider on its trailing edge.
function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "relative px-4 py-2.5 text-start align-middle text-xs font-medium whitespace-nowrap text-muted-foreground after:pointer-events-none after:absolute after:end-0 after:top-1/2 after:h-4 after:w-px after:-translate-y-1/2 after:rounded-sm after:bg-separator [&:has([role=checkbox])]:pe-0 [&:last-child:not(:only-child)]:after:hidden",
        "group-data-[variant=secondary]/table:bg-surface-secondary group-data-[variant=secondary]/table:first:rounded-s-[min(32px,var(--radius-2xl))] group-data-[variant=secondary]/table:last:rounded-e-[min(32px,var(--radius-2xl))]",
        "group-data-[variant=widget]/table:bg-surface-secondary",
        cellFocus,
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "h-full border-b border-separator-tertiary/50 bg-surface px-4 py-3 align-middle text-sm text-foreground group-data-[variant=secondary]/table:bg-transparent [&:has([role=checkbox])]:pe-0",
        cellFocus,
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("px-4 pt-2.5 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
};

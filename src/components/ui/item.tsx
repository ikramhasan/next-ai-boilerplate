import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

import { Separator } from "@/components/ui/separator";

// Item follows HeroUI Pro ItemCard (a single row card) and ItemGroup follows
// HeroUI Pro ListView (rows joined into one list).
//
// ItemGroup variants:
//   default    separate items stacked 8px apart
//   primary    ListView primary: a surface-secondary shell (20px radius, 4px
//              padding) with the items as one white card, divided by hairlines
//   secondary  ListView secondary: no shell; transparent items with a divider
//              under each
const itemGroupVariants = cva("group/item-group flex w-full flex-col", {
  variants: {
    variant: {
      default: "gap-2",
      primary:
        "rounded-[min(32px,calc(var(--radius)*2.5))] bg-surface-secondary p-1",
      secondary: "",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function ItemGroup({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof itemGroupVariants>) {
  return (
    <div
      role="list"
      data-slot="item-group"
      data-variant={variant}
      className={cn(itemGroupVariants({ variant, className }))}
      {...props}
    />
  );
}

function ItemSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="item-separator"
      orientation="horizontal"
      className={cn(
        "my-0 group-data-[variant=default]/item-group:my-1",
        className,
      )}
      {...props}
    />
  );
}

// Inside a ListView-style group the item drops its own card look: no radius
// (except the outer corners), no shadow, a hairline under every row but the
// last, and the ListView hover / selected tints.
const inList = [
  "group-data-[variant=primary]/item-group:rounded-none group-data-[variant=primary]/item-group:border-0 group-data-[variant=primary]/item-group:border-b group-data-[variant=primary]/item-group:border-separator-tertiary/50 group-data-[variant=primary]/item-group:bg-surface group-data-[variant=primary]/item-group:shadow-none group-data-[variant=primary]/item-group:first:rounded-t-[min(32px,var(--radius-2xl))] group-data-[variant=primary]/item-group:last:rounded-b-[min(32px,var(--radius-2xl))] group-data-[variant=primary]/item-group:last:border-b-0",
  "group-data-[variant=primary]/item-group:hover:bg-surface/40 group-data-[variant=primary]/item-group:aria-selected:bg-surface/10 group-data-[variant=primary]/item-group:data-selected:bg-surface/10 group-data-[variant=primary]/item-group:has-[[data-slot=checkbox][data-checked]]:bg-surface/10",
  "group-data-[variant=secondary]/item-group:rounded-none group-data-[variant=secondary]/item-group:border-0 group-data-[variant=secondary]/item-group:border-b group-data-[variant=secondary]/item-group:border-separator-tertiary/50 group-data-[variant=secondary]/item-group:bg-transparent group-data-[variant=secondary]/item-group:shadow-none group-data-[variant=secondary]/item-group:last:border-b-0",
  "group-data-[variant=secondary]/item-group:hover:bg-default/50 group-data-[variant=secondary]/item-group:aria-selected:bg-primary-soft group-data-[variant=secondary]/item-group:data-selected:bg-primary-soft group-data-[variant=secondary]/item-group:aria-selected:hover:bg-primary-soft-hover group-data-[variant=secondary]/item-group:data-selected:hover:bg-primary-soft-hover group-data-[variant=secondary]/item-group:has-[[data-slot=checkbox][data-checked]]:bg-primary-soft",
  "group-data-[variant=primary]/item-group:focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] group-data-[variant=primary]/item-group:focus-visible:ring-0 group-data-[variant=secondary]/item-group:focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] group-data-[variant=secondary]/item-group:focus-visible:ring-0",
];

// Links and buttons get HeroUI's pressable feedback: a currentColor wash at
// 8% on hover and 12% while pressed, fading in 150ms.
const pressable =
  "[a,button]:relative [a,button]:cursor-pointer [a,button]:overflow-hidden [a,button]:text-start [a,button]:before:pointer-events-none [a,button]:before:absolute [a,button]:before:inset-0 [a,button]:before:rounded-[inherit] [a,button]:before:bg-current [a,button]:before:opacity-0 [a,button]:before:transition-opacity [a,button]:before:duration-150 [a,button]:before:ease-smooth [a,button]:hover:before:opacity-[0.08] [a,button]:active:before:opacity-[0.12] motion-reduce:before:transition-none";

const itemVariants = cva(
  [
    "group/item flex w-full flex-wrap items-center rounded-[min(32px,var(--radius-2xl))] text-sm text-foreground no-highlight outline-none focus-visible:focus-ring aria-disabled:status-disabled data-disabled:status-disabled",
    "in-data-[slot=dropdown-menu-content]:bg-transparent in-data-[slot=dropdown-menu-content]:shadow-none in-data-[slot=menu-content]:bg-transparent in-data-[slot=menu-content]:shadow-none",
    pressable,
    ...inList,
  ],
  {
    variants: {
      variant: {
        default: "bg-surface shadow-surface",
        secondary: "bg-surface-secondary",
        tertiary: "bg-surface-tertiary",
        outline: "border border-border bg-transparent",
        muted: "bg-surface-secondary",
        transparent: "bg-transparent shadow-none",
      },
      size: {
        default: "gap-3 px-4 py-3",
        sm: "gap-2.5 px-3 py-2.5",
        xs: "gap-2 px-2.5 py-2 in-data-[slot=dropdown-menu-content]:p-0 in-data-[slot=menu-content]:p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Item({
  className,
  variant = "default",
  size = "default",
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof itemVariants>) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(itemVariants({ variant, size, className })),
      },
      props,
    ),
    render,
    state: {
      slot: "item",
      variant,
      size,
    },
  });
}

// `icon`: ItemCard's 36px rounded-square tile on the default fill (a
// half-transparent surface on the filled variants). `default`: a bare icon,
// muted like ListView's. `image`: a thumbnail.
const itemMediaVariants = cva(
  "flex shrink-0 items-center justify-center gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
        icon: "size-9 rounded-lg bg-default text-foreground group-data-[variant=muted]/item:bg-surface/50 group-data-[variant=secondary]/item:bg-surface/50 group-data-[variant=tertiary]/item:bg-surface/50 group-data-[size=xs]/item:size-7 group-data-[size=xs]/item:rounded-md [&_svg:not([class*='size-'])]:size-4",
        image:
          "size-10 overflow-hidden rounded-xl group-data-[size=sm]/item:size-8 group-data-[size=sm]/item:rounded-lg group-data-[size=xs]/item:size-6 group-data-[size=xs]/item:rounded-md [&_img]:size-full [&_img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function ItemMedia({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof itemMediaVariants>) {
  return (
    <div
      data-slot="item-media"
      data-variant={variant}
      className={cn(itemMediaVariants({ variant, className }))}
      {...props}
    />
  );
}

function ItemContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-content"
      className={cn(
        "flex min-w-0 flex-1 flex-col [&+[data-slot=item-content]]:flex-none",
        className,
      )}
      {...props}
    />
  );
}

function ItemTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-title"
      className={cn(
        "w-fit max-w-full truncate text-sm font-medium text-foreground underline-offset-4",
        className,
      )}
      {...props}
    />
  );
}

function ItemDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="item-description"
      className={cn(
        "mt-0.5 w-fit max-w-full truncate text-start text-xs font-normal text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function ItemActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-actions"
      className={cn(
        "ms-auto flex shrink-0 items-center gap-2 ps-2 *:[svg]:text-muted-foreground *:[svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function ItemHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-header"
      className={cn(
        "flex basis-full items-center justify-between gap-2",
        className,
      )}
      {...props}
    />
  );
}

function ItemFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-footer"
      className={cn(
        "flex basis-full items-center justify-between gap-2",
        className,
      )}
      {...props}
    />
  );
}

export {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
};

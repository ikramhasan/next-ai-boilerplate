import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

// HeroUI Pro Empty State: a centered column of header (media, title,
// description) and content (actions). The size sets the padding, the gap
// between header and content, the media circle and the type scale.
// No border or background by default; add `border border-dashed rounded-2xl`
// for the outline look or `bg-surface-secondary rounded-2xl` for a filled one.
const emptyVariants = cva(
  "group/empty flex min-w-0 flex-col items-center text-center text-sm text-muted-foreground",
  {
    variants: {
      size: {
        sm: "gap-3 px-4 py-6",
        md: "gap-4 px-6 py-8",
        lg: "gap-5 px-8 py-12",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

function Empty({
  className,
  size = "md",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyVariants>) {
  return (
    <div
      data-slot="empty"
      data-size={size}
      className={cn(emptyVariants({ size, className }))}
      {...props}
    />
  );
}

function EmptyHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-header"
      className={cn("flex flex-col items-center gap-2", className)}
      {...props}
    />
  );
}

// `icon`: the icon in a muted circle (40 / 48 / 56px by size). `default`:
// no chrome, for avatars or illustrations.
const emptyMediaVariants = cva(
  "flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        icon: "size-12 rounded-full bg-default text-foreground group-data-[size=lg]/empty:size-14 group-data-[size=sm]/empty:size-10 [&_svg:not([class*='size-'])]:size-5 group-data-[size=lg]/empty:[&_svg:not([class*='size-'])]:size-6 group-data-[size=sm]/empty:[&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function EmptyMedia({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyMediaVariants>) {
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      className={cn(emptyMediaVariants({ variant, className }))}
      {...props}
    />
  );
}

function EmptyTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-title"
      className={cn(
        "font-heading text-base font-semibold text-foreground group-data-[size=lg]/empty:text-lg group-data-[size=sm]/empty:text-sm",
        className,
      )}
      {...props}
    />
  );
}

function EmptyDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <div
      data-slot="empty-description"
      className={cn(
        "text-sm text-muted-foreground group-data-[size=sm]/empty:text-xs [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function EmptyContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-content"
      className={cn("flex min-w-0 flex-col items-center gap-2", className)}
      {...props}
    />
  );
}

export {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
};

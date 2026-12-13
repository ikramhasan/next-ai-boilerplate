import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

// HeroUI Surface: a background level and nothing else. Default sits on the
// page, secondary and tertiary are progressively stronger insets.
const surfaceVariants = cva("relative text-foreground", {
  variants: {
    variant: {
      default: "bg-surface text-surface-foreground",
      secondary: "bg-surface-secondary text-surface-secondary-foreground",
      tertiary: "bg-surface-tertiary text-surface-tertiary-foreground",
      transparent: "bg-transparent",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function Surface({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof surfaceVariants>) {
  return (
    <div
      data-slot="surface"
      data-variant={variant}
      className={cn(surfaceVariants({ variant, className }))}
      {...props}
    />
  );
}

// HeroUI Card: 24px radius, 16px padding, 12px between sections. The default
// card lifts off the page with the surface shadow (a 1px ring plus a 1px drop);
// secondary and tertiary are filled insets, so they skip the shadow.
const cardVariants = cva(
  "group/card relative flex flex-col overflow-visible rounded-[min(32px,var(--radius-3xl))] text-foreground",
  {
    variants: {
      variant: {
        default: "bg-surface shadow-surface",
        secondary: "bg-surface-secondary",
        tertiary: "bg-surface-tertiary",
        transparent: "border-none bg-transparent shadow-none",
      },
      size: {
        default: "gap-3 p-4",
        sm: "gap-2 p-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Card({
  className,
  size = "default",
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return (
    <div
      data-slot="card"
      data-size={size}
      data-variant={variant}
      className={cn(cardVariants({ variant, size, className }))}
      {...props}
    />
  );
}

// A column like HeroUI's header; turns into two columns when a CardAction is
// present so the action sits top-right of the title and description.
function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "group/card-header @container/card-header grid auto-rows-min items-start has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-action]:gap-x-3",
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-heading text-sm leading-6 font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("flex flex-1 flex-col gap-1", className)}
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex flex-row items-center", className)}
      {...props}
    />
  );
}

export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Surface,
};

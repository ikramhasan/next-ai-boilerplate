"use client";

import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import * as React from "react";

type AvatarSize = "sm" | "default" | "lg";
type AvatarColor = "default" | "accent" | "success" | "warning" | "danger";
type AvatarVariant = "default" | "soft";

interface AvatarOptions {
  size?: AvatarSize;
  color?: AvatarColor;
  variant?: AvatarVariant;
}

// Set by AvatarGroup for the avatars inside it, and by Avatar for its parts.
const AvatarGroupContext = React.createContext<AvatarOptions>({});
const AvatarContext = React.createContext<Required<AvatarOptions>>({
  size: "default",
  color: "default",
  variant: "default",
});

// HeroUI avatar: 32 / 40 / 48px. The radius lives in `--avatar-radius` (24px,
// 16px for `sm`, so all sizes are round) because the group's clip seam traces
// it. The root doesn't clip, so an AvatarBadge can sit on its edge.
const avatarVariants = cva(
  "group/avatar relative flex size-(--avatar-size) shrink-0 items-center justify-center rounded-(--avatar-radius) bg-default select-none",
  {
    variants: {
      size: {
        sm: "[--avatar-radius:calc(var(--radius)*2)] [--avatar-size:2rem]",
        default:
          "[--avatar-radius:calc(var(--radius)*3)] [--avatar-size:2.5rem]",
        lg: "[--avatar-radius:calc(var(--radius)*3)] [--avatar-size:3rem]",
      },
      variant: {
        default: "",
        soft: "bg-transparent",
      },
    },
  },
);

function Avatar({
  className,
  size,
  color,
  variant,
  ...props
}: Omit<AvatarPrimitive.Root.Props, "color"> & AvatarOptions) {
  const group = React.useContext(AvatarGroupContext);
  const options = {
    size: size ?? group.size ?? "default",
    color: color ?? group.color ?? "default",
    variant: variant ?? group.variant ?? "default",
  };

  return (
    <AvatarContext.Provider value={options}>
      <AvatarPrimitive.Root
        data-slot="avatar"
        data-size={options.size}
        data-color={options.color}
        data-variant={options.variant}
        className={cn(
          avatarVariants({ size: options.size, variant: options.variant }),
          className,
        )}
        {...props}
      />
    </AvatarContext.Provider>
  );
}

// Fades in over 250ms once it has loaded, on top of the fallback.
function AvatarImage({ className, ...props }: AvatarPrimitive.Image.Props) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn(
        "absolute inset-0 aspect-square size-full rounded-[inherit] object-cover transition-opacity duration-250 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

const avatarFallbackVariants = cva(
  "flex size-full items-center justify-center rounded-[inherit] bg-default font-medium [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      size: {
        sm: "text-xs",
        default: "text-sm",
        lg: "text-base [&>svg:not([class*='size-'])]:size-5",
      },
      color: {
        default: "text-default-soft-foreground",
        accent: "text-primary-soft-foreground",
        success: "text-success-soft-foreground",
        warning: "text-warning-soft-foreground",
        danger: "text-danger-soft-foreground",
      },
      variant: {
        default: "",
        soft: "",
      },
    },
    compoundVariants: [
      { variant: "soft", color: "default", className: "bg-default-soft" },
      { variant: "soft", color: "accent", className: "bg-primary-soft" },
      { variant: "soft", color: "success", className: "bg-success-soft" },
      { variant: "soft", color: "warning", className: "bg-warning-soft" },
      { variant: "soft", color: "danger", className: "bg-danger-soft" },
    ],
  },
);

function AvatarFallback({
  className,
  ...props
}: AvatarPrimitive.Fallback.Props) {
  const avatar = React.useContext(AvatarContext);

  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(avatarFallbackVariants(avatar), className)}
      {...props}
    />
  );
}

// HeroUI Badge (the notification kind): a dot, or a pill when it has content,
// with a 1px page-colored border, offset 25% past the avatar's corner.
const avatarBadgeVariants = cva(
  "absolute z-10 inline-flex shrink-0 items-center justify-center gap-0.5 border border-background bg-clip-padding font-medium select-none [&>svg]:pointer-events-none",
  {
    variants: {
      placement: {
        "top-right": "top-0 right-0 translate-x-1/4 -translate-y-1/4",
        "top-left": "top-0 left-0 -translate-x-1/4 -translate-y-1/4",
        "bottom-right": "right-0 bottom-0 translate-x-1/4 translate-y-1/4",
        "bottom-left": "bottom-0 left-0 -translate-x-1/4 translate-y-1/4",
      },
      size: {
        sm: "min-h-4 min-w-4 rounded-xl px-0.5 text-[10px] leading-[1.34] [&>svg:not([class*='size-'])]:size-2.5",
        default:
          "min-h-7 min-w-7 rounded-3xl px-0.5 text-xs leading-[1.34] [&>svg:not([class*='size-'])]:size-3.5",
        lg: "min-h-8 min-w-8 rounded-2xl px-0.5 text-sm leading-[1.43] [&>svg:not([class*='size-'])]:size-4",
      },
      color: {
        default: "text-default-foreground",
        accent: "text-primary-soft-foreground",
        success: "text-success-soft-foreground",
        warning: "text-warning-soft-foreground",
        danger: "text-danger-soft-foreground",
      },
      variant: {
        primary: "",
        secondary: "bg-default",
        soft: "",
      },
    },
    compoundVariants: [
      {
        variant: "primary",
        color: "default",
        className: "bg-default text-default-foreground",
      },
      {
        variant: "primary",
        color: "accent",
        className: "bg-primary text-primary-foreground",
      },
      {
        variant: "primary",
        color: "success",
        className: "bg-success text-success-foreground",
      },
      {
        variant: "primary",
        color: "warning",
        className: "bg-warning text-warning-foreground",
      },
      {
        variant: "primary",
        color: "danger",
        className: "bg-danger text-danger-foreground",
      },
      { variant: "soft", color: "default", className: "bg-default-soft" },
      { variant: "soft", color: "accent", className: "bg-primary-soft" },
      { variant: "soft", color: "success", className: "bg-success-soft" },
      { variant: "soft", color: "warning", className: "bg-warning-soft" },
      { variant: "soft", color: "danger", className: "bg-danger-soft" },
    ],
    defaultVariants: {
      placement: "bottom-right",
      size: "sm",
      color: "accent",
      variant: "primary",
    },
  },
);

function AvatarBadge({
  className,
  placement,
  size,
  color,
  variant,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> &
  VariantProps<typeof avatarBadgeVariants>) {
  return (
    <span
      data-slot="avatar-badge"
      className={cn(
        avatarBadgeVariants({ placement, size, color, variant }),
        className,
      )}
      {...props}
    />
  );
}

// HeroUI avatar group. Stacked avatars overlap by `--avatar-group-overlap`
// (0.5rem). `clip` (default) cuts a transparent 2px seam out of each covered
// avatar along the next one's outline; `ring` draws a page-colored ring.
// `grid` wraps them with a gap instead. `max` shows that many avatars and
// adds a count for the rest; an explicit AvatarGroupCount replaces it.
function AvatarGroup({
  className,
  size,
  color,
  variant,
  overlap = "clip",
  grid = false,
  max,
  children,
  ...props
}: React.ComponentProps<"div"> &
  AvatarOptions & {
    overlap?: "clip" | "ring";
    grid?: boolean;
    max?: number;
  }) {
  const t = useTranslations("ui.avatar");
  const items = React.Children.toArray(children);
  const hasCount = items.some(
    (child) => React.isValidElement(child) && child.type === AvatarGroupCount,
  );
  const hidden =
    max === undefined || hasCount ? 0 : Math.max(items.length - max, 0);
  const visible = hidden > 0 ? items.slice(0, max) : items;

  return (
    <div
      data-slot="avatar-group"
      data-size={size}
      data-overlap={grid ? undefined : overlap}
      data-grid={grid || undefined}
      className={cn(
        "group/avatar-group inline-flex items-center [--avatar-group-overlap:0.5rem] [--avatar-group-seam:2px]",
        grid
          ? "flex-wrap gap-3"
          : [
              "*:not-first:-ms-(--avatar-group-overlap)",
              overlap === "clip"
                ? "avatar-group-clip"
                : "*:relative *:shadow-[0_0_0_var(--avatar-group-seam)_var(--background)]",
            ],
        className,
      )}
      {...props}
    >
      <AvatarGroupContext.Provider value={{ size, color, variant }}>
        {visible}
        {hidden > 0 && (
          <AvatarGroupCount>{t("more", { count: hidden })}</AvatarGroupCount>
        )}
      </AvatarGroupContext.Provider>
    </div>
  );
}

// The overflow count: an avatar with a neutral fallback, sized like the
// avatars around it.
function AvatarGroupCount({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const group = React.useContext(AvatarGroupContext);
  const size = group.size ?? "default";

  return (
    <div
      data-slot="avatar-group-count"
      data-size={size}
      className={cn(
        avatarVariants({ size, variant: group.variant ?? "default" }),
        "group-has-data-[size=sm]/avatar-group:size-8 group-has-data-[size=sm]/avatar-group:rounded-2xl group-has-data-[size=lg]/avatar-group:size-12",
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          avatarFallbackVariants({
            size,
            color: group.color ?? "default",
            variant: group.variant ?? "default",
          }),
          "group-has-data-[size=sm]/avatar-group:text-xs group-has-data-[size=lg]/avatar-group:text-base",
        )}
      >
        {children}
      </span>
    </div>
  );
}

export {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
};

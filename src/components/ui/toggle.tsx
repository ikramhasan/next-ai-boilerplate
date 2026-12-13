"use client";

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI toggle button: a pill like Button, 4px taller on touch screens below
// `md`, with a size-dependent press scale. Selected (Base UI `data-pressed`,
// i.e. toggled on) switches to the soft primary colors.
const toggleVariants = cva(
  "group/toggle relative isolate inline-flex w-fit shrink-0 origin-center transform-gpu items-center justify-center gap-2 rounded-3xl text-sm font-medium whitespace-nowrap no-highlight outline-none select-none [transition:transform_250ms_var(--ease-smooth),scale_250ms_var(--ease-smooth),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] focus-visible:focus-ring disabled:status-disabled aria-disabled:status-disabled aria-invalid:outline-1 aria-invalid:outline-danger aria-invalid:outline-solid data-pressed:bg-primary-soft data-pressed:text-primary-soft-foreground hover:data-pressed:bg-primary-soft-hover active:data-pressed:bg-primary-soft-hover motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:self-center [&_svg:not([class*='size-'])]:-mx-0.5",
  {
    variants: {
      variant: {
        default:
          "bg-default text-current hover:bg-default-hover active:bg-default-hover",
        ghost:
          "bg-transparent text-default-foreground hover:bg-default active:bg-default",
        outline:
          "border border-border bg-transparent text-default-foreground hover:bg-default/60 active:bg-default/60 data-pressed:border-transparent",
      },
      size: {
        sm: "h-9 px-3 active:scale-[0.98] md:h-8 [&_svg:not([class*='size-'])]:size-4",
        default:
          "h-10 px-4 active:scale-[0.97] md:h-9 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
        lg: "h-11 px-4 text-base active:scale-[0.96] md:h-10 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
        "icon-sm":
          "size-9 active:scale-[0.98] md:size-8 [&_svg:not([class*='size-'])]:size-4",
        icon: "size-10 active:scale-[0.97] md:size-9 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
        "icon-lg":
          "size-11 active:scale-[0.96] md:size-10 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      data-variant={variant}
      data-size={size}
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Toggle, toggleVariants };

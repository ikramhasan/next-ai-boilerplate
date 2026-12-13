import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI button: pill shape, 4px taller on touch screens below `md`, and a
// scale-down press (0.98 / 0.97 / 0.96 by size). Hover only applies on devices
// that can hover; the pressed background matches the hover one.
const buttonVariants = cva(
  "group/button relative isolate inline-flex w-fit shrink-0 origin-center transform-gpu items-center justify-center rounded-3xl text-sm font-medium whitespace-nowrap no-highlight outline-none select-none [transition:transform_250ms_var(--ease-smooth),scale_250ms_var(--ease-smooth),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] focus-visible:focus-ring active:will-change-transform disabled:status-disabled aria-disabled:status-disabled aria-invalid:outline-1 aria-invalid:outline-danger aria-invalid:outline-solid motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:self-center [&_svg:not([data-slot=spinner])]:-mx-0.5",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover",
        secondary:
          "bg-default text-primary-soft-foreground hover:bg-default-hover active:bg-default-hover aria-expanded:bg-default-hover",
        tertiary:
          "bg-default text-default-foreground hover:bg-default-hover active:bg-default-hover aria-expanded:bg-default-hover",
        outline:
          "border border-border bg-transparent text-default-foreground hover:bg-default/60 active:bg-default/60 aria-expanded:bg-default/60",
        ghost:
          "bg-transparent text-default-foreground hover:bg-default active:bg-default aria-expanded:bg-default",
        destructive:
          "bg-danger text-danger-foreground hover:bg-danger-hover active:bg-danger-hover",
        "destructive-soft":
          "bg-danger-soft text-danger-soft-foreground hover:bg-danger-soft-hover active:bg-danger-soft-hover",
        link: "h-fit! rounded-xl px-0! text-link decoration-separator-tertiary decoration-[1.5px] underline-offset-4 [transition:color_100ms_var(--ease-smooth),opacity_100ms_var(--ease-out)] hover:underline hover:decoration-muted-foreground/50 active:scale-100! active:underline active:decoration-muted-foreground",
      },
      size: {
        xs: "h-8 gap-1.5 px-2.5 text-xs active:scale-[0.98] md:h-7 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-9 gap-2 px-3 active:scale-[0.98] md:h-8 [&_svg:not([class*='size-'])]:size-4",
        default:
          "h-10 gap-2 px-4 active:scale-[0.97] md:h-9 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
        lg: "h-11 gap-2 px-4 text-base active:scale-[0.96] md:h-10 [&_svg:not([class*='size-'])]:my-0.5 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:my-1 sm:[&_svg:not([class*='size-'])]:size-4",
        "icon-xs":
          "size-8 active:scale-[0.98] md:size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm":
          "size-9 active:scale-[0.98] md:size-8 [&_svg:not([class*='size-'])]:size-4",
        icon: "size-10 active:scale-[0.97] md:size-9 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-4",
        "icon-lg":
          "size-11 active:scale-[0.96] md:size-10 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };

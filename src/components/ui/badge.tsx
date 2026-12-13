import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI Chip. HeroUI's variants (`primary`, `secondary`, `tertiary`, `soft`)
// combine with a `color`; the shadcn variants keep their meaning:
//   default → primary + accent   secondary → secondary (neutral fill)
//   destructive → soft + danger  outline / ghost / link → no HeroUI equivalent
// HeroUI pads the label 2px more than the edge icons, so text-only chips get
// the extra padding and an icon at either end sits 2px closer to the edge.
// `color` comes first so each variant can override its text color.
const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-2xl font-medium whitespace-nowrap outline-none focus-visible:focus-ring [&>svg]:pointer-events-none [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-3",
  {
    variants: {
      color: {
        accent: "text-primary-soft-foreground",
        default: "text-default-foreground",
        success: "text-success-soft-foreground",
        warning: "text-warning-soft-foreground",
        danger: "text-danger-soft-foreground",
      },
      variant: {
        default:
          "bg-primary text-primary-foreground [a]:hover:bg-primary-hover",
        primary: "bg-default",
        secondary: "bg-default",
        tertiary: "bg-transparent",
        soft: "bg-default-soft",
        destructive:
          "bg-danger-soft text-danger-soft-foreground [a]:hover:bg-danger-soft-hover",
        outline:
          "bg-transparent text-default-foreground inset-ring inset-ring-border [a]:hover:bg-default",
        ghost: "bg-transparent text-default-foreground hover:bg-default",
        link: "bg-transparent text-link underline-offset-4 hover:underline",
      },
      size: {
        sm: "px-1.5 py-0 text-xs leading-5 has-[>svg:first-child]:ps-1 has-[>svg:last-child]:pe-1",
        default:
          "px-2.5 py-0.5 text-xs leading-5 has-[>svg:first-child]:ps-2 has-[>svg:last-child]:pe-2",
        lg: "px-3.5 py-1 text-sm leading-5 has-[>svg:first-child]:ps-3 has-[>svg:last-child]:pe-3",
      },
    },
    compoundVariants: [
      {
        variant: ["default", "primary"],
        color: "default",
        className: "bg-default text-default-foreground",
      },
      {
        variant: ["default", "primary"],
        color: "accent",
        className: "bg-primary text-primary-foreground",
      },
      {
        variant: ["default", "primary"],
        color: "success",
        className: "bg-success text-success-foreground",
      },
      {
        variant: ["default", "primary"],
        color: "warning",
        className: "bg-warning text-warning-foreground",
      },
      {
        variant: ["default", "primary"],
        color: "danger",
        className: "bg-danger text-danger-foreground",
      },
      {
        variant: "soft",
        color: "accent",
        className: "bg-primary-soft text-primary-soft-foreground",
      },
      {
        variant: "soft",
        color: "success",
        className: "bg-success-soft text-success-soft-foreground",
      },
      {
        variant: "soft",
        color: "warning",
        className: "bg-warning-soft text-warning-soft-foreground",
      },
      {
        variant: "soft",
        color: "danger",
        className: "bg-danger-soft text-danger-soft-foreground",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  color,
  size = "default",
  render,
  ...props
}: Omit<useRender.ComponentProps<"span">, "color"> &
  VariantProps<typeof badgeVariants>) {
  // HeroUI's default color is the neutral one, except for shadcn's `default`
  // (solid primary) and `destructive` variants.
  const resolvedColor =
    color ??
    (variant === "default"
      ? "accent"
      : variant === "destructive"
        ? "danger"
        : "default");

  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(
          badgeVariants({ variant, color: resolvedColor, size }),
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge, badgeVariants };

"use client";

import { Separator as SeparatorPrimitive } from "@base-ui/react/separator";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI separator: a 1px rounded line. `secondary` and `tertiary` stay
// visible on the matching surface levels.
const separatorVariants = cva(
  "shrink-0 rounded-sm border-y-0 data-horizontal:h-px data-horizontal:w-full data-vertical:h-auto data-vertical:min-h-2 data-vertical:w-px data-vertical:self-stretch",
  {
    variants: {
      variant: {
        default: "bg-separator",
        secondary: "bg-separator-secondary",
        tertiary: "bg-separator-tertiary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Separator({
  className,
  orientation = "horizontal",
  variant = "default",
  ...props
}: SeparatorPrimitive.Props & VariantProps<typeof separatorVariants>) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      data-variant={variant}
      orientation={orientation}
      className={cn(separatorVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Separator };

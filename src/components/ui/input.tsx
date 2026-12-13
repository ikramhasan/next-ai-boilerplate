import { Input as InputPrimitive } from "@base-ui/react/input";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

// HeroUI input: borderless field fill with a hairline shadow ring, 12px radius,
// 16px text on touch screens below `sm` (no iOS zoom) and 14px above. The fill
// lives in `--field-bg` so the autofill cover (`field-autofill`) can match it.
// `secondary` drops the shadow and uses the translucent `fill`, for fields that
// sit on a surface.
const inputVariants = cva(
  "w-full min-w-0 rounded-(--field-radius) bg-(--field-bg) px-3 py-2 text-base text-field-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] field-autofill file:inline-flex file:h-5 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-field-foreground placeholder:text-field-placeholder focus-visible:focus-field-ring disabled:status-disabled aria-disabled:status-disabled aria-invalid:invalid-field-ring motion-reduce:transition-none sm:text-sm",
  {
    variants: {
      variant: {
        primary:
          "shadow-(--field-shadow) [--field-bg:var(--field-background)] hover:not-focus:[--field-bg:var(--field-hover)] focus:[--field-bg:var(--field-focus)]",
        secondary:
          "[--field-autofill-base:var(--surface)] [--field-bg:var(--fill)] hover:not-focus:[--field-bg:var(--fill-hover)] focus:[--field-bg:var(--fill)]",
      },
    },
    defaultVariants: {
      variant: "primary",
    },
  },
);

function Input({
  className,
  type,
  variant = "primary",
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      data-variant={variant}
      className={cn(inputVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Input };

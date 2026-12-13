import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

// HeroUI textarea: the Input field look (borderless fill, hairline shadow ring,
// 12px radius) at a 38px minimum, sized by `rows` and resizable vertically.
const textareaVariants = cva(
  "block min-h-[38px] w-full rounded-(--field-radius) bg-(--field-bg) px-3 py-2 text-base text-field-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] field-autofill placeholder:text-field-placeholder focus-visible:focus-field-ring disabled:status-disabled aria-disabled:status-disabled aria-invalid:invalid-field-ring motion-reduce:transition-none sm:text-sm",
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

function Textarea({
  className,
  variant = "primary",
  ...props
}: React.ComponentProps<"textarea"> & VariantProps<typeof textareaVariants>) {
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      className={cn(textareaVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Textarea };

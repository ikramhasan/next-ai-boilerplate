"use client";

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { CheckboxGroup as CheckboxGroupPrimitive } from "@base-ui/react/checkbox-group";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI checkbox: a 16px field-colored square. Checking grows a primary fill
// from 70% (::before, 100ms) while the check mark draws itself in through its
// stroke-dashoffset (150ms linear, 15ms delay). Unchecking reverses both.
const checkboxVariants = cva(
  [
    "group/checkbox peer relative inline-flex size-4 shrink-0 items-center justify-center rounded-md border-(length:--border-width-field) border-field-border bg-field shadow-field outline-none no-highlight [transition:background-color_200ms_var(--ease-out),border-color_200ms_var(--ease-out),transform_100ms_var(--ease-out)] select-none motion-reduce:transition-none",
    // Fill layer
    "before:pointer-events-none before:absolute before:inset-0 before:z-0 before:origin-center before:scale-70 before:rounded-[inherit] before:bg-primary before:opacity-0 before:content-[''] before:[transition:scale_100ms_linear,opacity_200ms_linear,background-color_200ms_var(--ease-out)] motion-reduce:before:transition-none",
    // Hit area
    "after:absolute after:-inset-x-3 after:-inset-y-2",
    // States
    "hover:border-field-border-hover hover:before:bg-primary-hover group-hover/field:border-field-border-hover group-hover/field:before:bg-primary-hover focus-visible:focus-ring data-checked:border-transparent data-checked:before:scale-100 data-checked:before:opacity-100 data-indeterminate:border-transparent data-indeterminate:before:scale-100 data-indeterminate:before:opacity-100 data-indeterminate:active:before:bg-primary-hover data-disabled:status-disabled",
    // Invalid: a danger ring while unchecked, a danger fill once checked
    "aria-invalid:not-data-checked:not-data-indeterminate:invalid-field-ring data-invalid:not-data-checked:not-data-indeterminate:invalid-field-ring aria-invalid:data-checked:bg-danger aria-invalid:data-checked:before:bg-danger aria-invalid:data-indeterminate:before:bg-danger data-invalid:data-checked:bg-danger data-invalid:data-checked:before:bg-danger data-invalid:data-indeterminate:before:bg-danger",
  ],
  {
    variants: {
      variant: {
        default: "",
        // For use on surfaces: a default-colored, shadowless box
        secondary: "bg-default shadow-none",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Checkbox({
  className,
  variant = "default",
  ...props
}: CheckboxPrimitive.Root.Props & VariantProps<typeof checkboxVariants>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      data-variant={variant}
      className={cn(checkboxVariants({ variant }), className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        keepMounted
        data-slot="checkbox-indicator"
        className="relative z-10 flex size-3 items-center justify-center text-primary-foreground group-aria-invalid/checkbox:text-danger-foreground group-data-invalid/checkbox:text-danger-foreground"
      >
        <svg
          aria-hidden="true"
          data-slot="checkbox-indicator-checkmark"
          fill="none"
          stroke="currentColor"
          strokeDasharray="22"
          strokeLinecap="round"
          strokeLinejoin="round"
          viewBox="0 0 17 18"
          className="size-2.5 transform-gpu stroke-[2.5px] [stroke-dashoffset:66] transition-all duration-200 group-data-checked/checkbox:[stroke-dashoffset:44] group-data-checked/checkbox:[transition:stroke-dashoffset_150ms_linear_15ms] motion-reduce:transition-none!"
        >
          <polyline points="1 9 7 14 15 4" />
        </svg>
        <svg
          aria-hidden="true"
          data-slot="checkbox-indicator-indeterminate"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="3"
          viewBox="0 0 24 24"
          className="absolute size-3 transform-gpu opacity-0 [transition:opacity_200ms_linear] group-data-indeterminate/checkbox:opacity-100 motion-reduce:transition-none"
        >
          <line x1="21" x2="3" y1="12" y2="12" />
        </svg>
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

// HeroUI CheckboxGroup: a column where every checkbox row after the group's
// label and description sits 16px below the previous one.
function CheckboxGroup({ className, ...props }: CheckboxGroupPrimitive.Props) {
  return (
    <CheckboxGroupPrimitive
      data-slot="checkbox-group"
      className={cn(
        "flex flex-col *:data-[slot=checkbox]:not-first:mt-4 *:data-[slot=field]:not-first:mt-4",
        className,
      )}
      {...props}
    />
  );
}

export { Checkbox, CheckboxGroup };

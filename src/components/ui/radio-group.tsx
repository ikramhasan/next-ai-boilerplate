"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cn } from "cn";

// HeroUI RadioGroup: a column where each radio row after the group's label and
// description sits 16px below the previous one, or a wrapping row with a 16px
// gap. `secondary` is the lower-emphasis look for use on surfaces.
function RadioGroup({
  className,
  orientation = "vertical",
  variant = "default",
  ...props
}: RadioGroupPrimitive.Props & {
  orientation?: "vertical" | "horizontal";
  variant?: "default" | "secondary";
}) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      data-orientation={orientation}
      data-variant={variant}
      aria-orientation={orientation}
      className={cn(
        "group/radio-group flex w-full",
        orientation === "horizontal"
          ? "flex-row flex-wrap gap-4"
          : "flex-col *:data-[slot=field]:not-first:mt-4 *:data-[slot=radio-group-item]:not-first:mt-4",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI radio: a 16px field-colored circle. Selecting fills it with the
// primary color while the inner disc shrinks from full size to a 6px dot
// (200ms); pressing a selected radio grows the dot to 8px and snaps the
// control to 95%.
function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className={cn(
        "group/radio-group-item peer relative inline-flex size-4 shrink-0 items-center justify-center rounded-full border-(length:--border-width-field) border-field-border bg-field shadow-field outline-none no-highlight [transition:background-color_200ms_var(--ease-out),border-color_200ms_var(--ease-out),transform_100ms_var(--ease-out)] select-none motion-reduce:transition-none",
        "after:absolute after:-inset-x-3 after:-inset-y-2",
        "group-data-[variant=secondary]/radio-group:shadow-none group-data-[variant=secondary]/radio-group:data-unchecked:bg-default",
        "hover:border-field-border-hover group-hover/field:border-field-border-hover focus-visible:focus-ring active:scale-95 group-active/field:scale-95",
        "data-checked:border-transparent data-checked:bg-primary data-checked:active:bg-primary-hover data-checked:group-active/field:bg-primary-hover",
        "aria-invalid:invalid-field-ring data-invalid:invalid-field-ring data-disabled:status-disabled",
        className,
      )}
      {...props}
    >
      <RadioPrimitive.Indicator
        keepMounted
        data-slot="radio-group-indicator"
        className={cn(
          "pointer-events-none absolute inset-0 flex items-center justify-center",
          "before:size-full before:scale-100 before:rounded-full before:bg-field before:content-[''] before:[transition:scale_200ms_var(--ease-out),background-color_200ms_var(--ease-out)] motion-reduce:before:transition-none",
          "group-hover/field:data-unchecked:before:bg-field-hover group-hover/radio-group-item:data-unchecked:before:bg-field-hover",
          "data-checked:before:scale-[0.4286] data-checked:before:bg-primary-foreground group-active/field:data-checked:before:scale-[0.5714] group-active/radio-group-item:data-checked:before:scale-[0.5714]",
          "group-data-[variant=secondary]/radio-group:data-unchecked:before:bg-default group-data-[variant=secondary]/radio-group:group-hover/radio-group-item:data-unchecked:before:bg-default-hover group-data-[variant=secondary]/radio-group:group-hover/field:data-unchecked:before:bg-default-hover",
        )}
      />
    </RadioPrimitive.Root>
  );
}

export { RadioGroup, RadioGroupItem };

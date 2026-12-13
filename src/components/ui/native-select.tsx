import { cva } from "class-variance-authority";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import type * as React from "react";

// HeroUI Pro native select: the Input field look (borderless fill, hairline
// shadow ring, 12px radius, 36px tall) on a native <select>, with the chevron
// in the placeholder color 8px from the end. Unlike text fields, keyboard focus
// draws the offset control ring. The placeholder option (value "") shows in the
// placeholder color.
const nativeSelectVariants = cva(
  "min-h-9 w-full min-w-0 cursor-pointer appearance-none rounded-(--field-radius) py-2 ps-3 pe-8 text-sm text-field-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] focus-visible:focus-ring disabled:status-disabled aria-invalid:invalid-field-ring has-[option[value='']:checked]:text-field-placeholder motion-reduce:transition-none data-[size=sm]:min-h-8 data-[size=sm]:py-1.5",
  {
    variants: {
      variant: {
        primary:
          "bg-field shadow-(--field-shadow) hover:bg-field-hover focus:bg-field-focus",
        secondary: "bg-fill hover:bg-fill-hover focus:bg-fill",
      },
    },
    defaultVariants: {
      variant: "primary",
    },
  },
);

type NativeSelectProps = Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default";
  variant?: "primary" | "secondary";
};

function NativeSelect({
  className,
  size = "default",
  variant = "primary",
  ...props
}: NativeSelectProps) {
  return (
    <div
      className={cn(
        "group/native-select relative inline-flex w-fit items-center",
        className,
      )}
      data-slot="native-select-wrapper"
      data-size={size}
      data-variant={variant}
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={nativeSelectVariants({ variant })}
        {...props}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute end-2 top-1/2 size-4 -translate-y-1/2 text-field-placeholder select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  );
}

function NativeSelectOption({
  className,
  ...props
}: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  );
}

function NativeSelectOptGroup({
  className,
  ...props
}: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  );
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };

"use client";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

import { Button } from "@/components/ui/button";

// HeroUI input group: one field shell (fill, hairline shadow ring, 12px radius,
// 36px minimum) around a bare control and its addons. The shell takes the focus
// ring when its own control is focused, not a button in an addon. Addons map to
// HeroUI's prefix (`inline-start`) and suffix (`inline-end`).
const inputGroupVariants = cva(
  "group/input-group relative flex min-h-9 w-full min-w-0 items-center rounded-(--field-radius) bg-(--field-bg) text-sm text-field-foreground outline-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] motion-reduce:transition-none not-in-data-[slot=combobox-content]:has-[>[data-slot=input-group-control]:focus-visible]:focus-field-ring has-[>[data-slot][aria-invalid=true]]:invalid-field-ring aria-invalid:invalid-field-ring has-[>[data-slot=input-group-control]:disabled]:status-disabled data-[disabled=true]:status-disabled has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto has-[>textarea]:items-start has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:*:data-[slot=input-group-control]:rounded-e-none has-[>[data-align=inline-end]]:*:data-[slot=input-group-control]:pe-0 has-[>[data-align=inline-start]]:*:data-[slot=input-group-control]:rounded-s-none has-[>[data-align=inline-start]]:*:data-[slot=input-group-control]:ps-0",
  {
    variants: {
      variant: {
        primary:
          "shadow-(--field-shadow) [--field-bg:var(--field-background)] hover:not-focus-within:[--field-bg:var(--field-hover)] has-[>[data-slot=input-group-control]:focus-visible]:[--field-bg:var(--field-focus)]",
        secondary:
          "[--field-autofill-base:var(--surface)] [--field-bg:var(--fill)] hover:not-focus-within:[--field-bg:var(--fill-hover)] has-[>[data-slot=input-group-control]:focus-visible]:[--field-bg:var(--fill)]",
      },
    },
    defaultVariants: {
      variant: "primary",
    },
  },
);

function InputGroup({
  className,
  variant = "primary",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupVariants>) {
  return (
    <div
      data-slot="input-group"
      data-variant={variant}
      role="group"
      className={cn(inputGroupVariants({ variant }), className)}
      {...props}
    />
  );
}

const inputGroupAddonVariants = cva(
  "flex h-auto cursor-text items-center justify-center gap-2 text-sm text-field-placeholder select-none [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth)] motion-reduce:transition-none [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      align: {
        "inline-start":
          "order-first self-stretch px-3 group-has-[>textarea]/input-group:items-start group-has-[>textarea]/input-group:pt-2 has-[>button]:ps-1.5 has-[>kbd]:ps-2",
        "inline-end":
          "order-last self-stretch px-3 group-has-[>textarea]/input-group:items-start group-has-[>textarea]/input-group:pt-2 has-[>button]:pe-1.5 has-[>kbd]:pe-2",
        "block-start":
          "order-first w-full justify-start px-3 pt-2 [.border-b]:pb-2",
        "block-end":
          "order-last w-full justify-start px-3 pb-2 [.border-t]:pt-2",
      },
    },
    defaultVariants: {
      align: "inline-start",
    },
  },
);

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), className)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) {
          return;
        }
        e.currentTarget.parentElement
          ?.querySelector<HTMLElement>("input, textarea")
          ?.focus();
      }}
      {...props}
    />
  );
}

// HeroUI puts a regular Button in the suffix. Each size maps to the matching
// Button size; the extra-small ones are pinned to 24px at every breakpoint so
// they fit inside the 36px shell.
const inputGroupButtonVariants = cva("shadow-none", {
  variants: {
    size: {
      xs: "h-6 gap-1 px-2 md:h-6 [&>svg:not([class*='size-'])]:size-3.5",
      sm: "",
      "icon-xs": "size-6 md:size-6",
      "icon-sm": "",
    },
  },
  defaultVariants: {
    size: "xs",
  },
});

function InputGroupButton({
  className,
  type = "button",
  variant = "ghost",
  size = "xs",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
  VariantProps<typeof inputGroupButtonVariants> & {
    type?: "button" | "submit" | "reset";
  }) {
  return (
    <Button
      type={type}
      data-size={size}
      variant={variant}
      size={size ?? "xs"}
      className={cn(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  );
}

function InputGroupText({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "flex items-center gap-2 text-sm text-field-placeholder [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

const inputGroupControl =
  "w-full min-w-0 flex-1 rounded-(--field-radius) border-0 bg-transparent px-3 py-2 text-base text-field-foreground shadow-none outline-none field-autofill placeholder:text-field-placeholder disabled:cursor-not-allowed sm:text-sm";

function InputGroupInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      data-slot="input-group-control"
      className={cn(inputGroupControl, className)}
      {...props}
    />
  );
}

function InputGroupTextarea({
  className,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="input-group-control"
      className={cn(inputGroupControl, "min-h-[38px] resize-y", className)}
      {...props}
    />
  );
}

export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
};

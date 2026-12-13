"use client";

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

import { Separator } from "@/components/ui/separator";
import { toggleVariants } from "@/components/ui/toggle";

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
    orientation?: "horizontal" | "vertical";
  }
>({
  size: "default",
  variant: "default",
  spacing: 0,
  orientation: "horizontal",
});

// HeroUI toggle button group. `spacing={0}` (default) is HeroUI's attached
// group: items touch, only the outer corners stay rounded, presses don't
// scale, and the focus ring is drawn inside the item. Any other spacing is
// HeroUI's detached group (`spacing={1}` matches its 4px gap).
function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  orientation = "horizontal",
  children,
  ...props
}: ToggleGroupPrimitive.Props &
  VariantProps<typeof toggleVariants> & {
    spacing?: number;
    orientation?: "horizontal" | "vertical";
  }) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      orientation={orientation}
      style={{ "--gap": spacing } as React.CSSProperties}
      className={cn(
        "group/toggle-group inline-flex w-fit flex-row items-center justify-center gap-[--spacing(var(--gap))] data-vertical:flex-col",
        className,
      )}
      {...props}
    >
      <ToggleGroupContext.Provider
        value={{ variant, size, spacing, orientation }}
      >
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  );
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext);

  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        "focus-visible:z-10",
        "group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:active:scale-100 group-data-[spacing=0]/toggle-group:focus-visible:ring-inset group-data-[spacing=0]/toggle-group:focus-visible:[--tw-ring-offset-width:0px]",
        "group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-s-3xl group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-e-3xl group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-3xl group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-3xl",
        "group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:not-first:border-s-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:not-last:border-e-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:not-first:border-t-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:not-last:border-b-0",
        className,
      )}
      {...props}
    >
      {children}
    </TogglePrimitive>
  );
}

// HeroUI's divider between attached items. Render it as the first child of
// every item except the first; it follows the item's text color and is hidden
// in a detached group. Its orientation is the line's direction: `vertical`
// (default) in a horizontal group, `horizontal` in a vertical one.
function ToggleGroupSeparator({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="toggle-group-separator"
      orientation={orientation}
      aria-hidden
      render={<span />}
      className={cn(
        "pointer-events-none absolute rounded-sm bg-current opacity-15 [transition:opacity_150ms_var(--ease-smooth)] hidden group-data-[spacing=0]/toggle-group:block motion-reduce:transition-none",
        "data-vertical:-start-px data-vertical:top-1/4 data-vertical:h-1/2 data-vertical:w-px",
        "data-horizontal:start-1/4 data-horizontal:-top-px data-horizontal:h-px data-horizontal:w-1/2",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup, ToggleGroupItem, ToggleGroupSeparator };

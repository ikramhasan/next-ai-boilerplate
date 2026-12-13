"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type * as React from "react";

// HeroUI Dropdown + Menu: overlay surface with 22px corners (radius-2xl plus
// the 6px inset), 36px rows with 16px corners, hover fills with `default`,
// keyboard focus shows the focus ring, rows shrink to 0.98 while pressed.
const menuItemClass =
  "group/dropdown-menu-item relative flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-1.5 text-sm font-medium outline-none select-none no-highlight [transition:transform_250ms_var(--ease-out-quart),scale_250ms_var(--ease-out-quart),box-shadow_150ms_var(--ease-out)] hover:bg-default focus-visible:focus-ring active:scale-[0.98] data-disabled:status-disabled data-inset:ps-7 motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground";

function DropdownMenu({ ...props }: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuPortal({ ...props }: MenuPrimitive.Portal.Props) {
  return <MenuPrimitive.Portal data-slot="dropdown-menu-portal" {...props} />;
}

function DropdownMenuTrigger({ ...props }: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

function DropdownMenuContent({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 8,
  className,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<
    MenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            "z-50 flex max-h-(--available-height) max-w-[calc(100svw-2rem)] min-w-[min(--spacing(55),calc(100svw-2rem))] scroll-py-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[min(32px,calc(var(--radius-2xl)+--spacing(1.5)))] bg-overlay p-1.5 text-sm text-overlay-foreground shadow-overlay outline-none scrollbar-thin motion-popup data-closed:overflow-hidden",
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

function DropdownMenuGroup({ className, ...props }: MenuPrimitive.Group.Props) {
  return (
    <MenuPrimitive.Group
      data-slot="dropdown-menu-group"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: MenuPrimitive.GroupLabel.Props & {
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "w-full px-2 pt-1.5 pb-1 text-start text-xs font-medium text-muted-foreground data-inset:ps-7",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: MenuPrimitive.Item.Props & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        menuItemClass,
        "data-[variant=destructive]:text-danger data-[variant=destructive]:[&_svg:not([class*='text-'])]:text-danger",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSub({ ...props }: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />;
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      className={cn(menuItemClass, "pe-7", className)}
      {...props}
    >
      {children}
      <ChevronRightIcon
        data-slot="dropdown-menu-sub-trigger-indicator"
        className="absolute end-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </MenuPrimitive.SubmenuTrigger>
  );
}

function DropdownMenuSubContent({
  align = "start",
  alignOffset = 0,
  side = "right",
  sideOffset = 7,
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      data-slot="dropdown-menu-sub-content"
      className={className}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      {...props}
    />
  );
}

// HeroUI's selection mark: a checkmark drawn with a stroke dash. Checking draws
// it in 100ms; unchecking a checkbox row erases it over 300ms, a radio row
// clears at once.
function MenuCheckmark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 17 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={22}
      className={cn(
        "size-2.5 [stroke-dashoffset:66] group-data-[checked]/dropdown-menu-item:[stroke-dashoffset:44] group-data-[checked]/dropdown-menu-item:[transition:stroke-dashoffset_100ms_linear] motion-reduce:transition-none!",
        className,
      )}
    >
      <polyline points="1 9 7 14 15 4" />
    </svg>
  );
}

const menuIndicatorClass =
  "pointer-events-none absolute start-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-muted-foreground";

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  ...props
}: MenuPrimitive.CheckboxItem.Props & {
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      className={cn(menuItemClass, "ps-7", className)}
      checked={checked}
      {...props}
    >
      <MenuPrimitive.CheckboxItemIndicator
        keepMounted
        data-slot="dropdown-menu-checkbox-item-indicator"
        className={menuIndicatorClass}
      >
        <MenuCheckmark className="transition-all duration-300" />
      </MenuPrimitive.CheckboxItemIndicator>
      {children}
    </MenuPrimitive.CheckboxItem>
  );
}

function DropdownMenuRadioGroup({
  className,
  ...props
}: MenuPrimitive.RadioGroup.Props) {
  return (
    <MenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.RadioItem.Props & {
  inset?: boolean;
}) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      className={cn(menuItemClass, "ps-7", className)}
      {...props}
    >
      <MenuPrimitive.RadioItemIndicator
        keepMounted
        data-slot="dropdown-menu-radio-item-indicator"
        className={menuIndicatorClass}
      >
        <MenuCheckmark />
      </MenuPrimitive.RadioItemIndicator>
      {children}
    </MenuPrimitive.RadioItem>
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props) {
  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn(
        "ms-[3%] h-px w-[94%] shrink-0 rounded-sm bg-separator",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI `Kbd` (light variant) in the item's keyboard slot.
function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        "ms-auto inline-flex h-6 shrink-0 items-center rounded-lg px-2 font-sans text-sm font-medium whitespace-nowrap text-muted-foreground [word-spacing:-0.25rem]",
        className,
      )}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};

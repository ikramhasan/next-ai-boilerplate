"use client";

import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type * as React from "react";

// HeroUI Pro ContextMenu: the Dropdown look with 24px popover corners, 8px row
// padding and 4px around separators. Opens at the pointer, 2px below it.
const menuItemClass =
  "group/context-menu-item relative flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 text-sm font-medium outline-none select-none no-highlight [transition:transform_250ms_var(--ease-out-quart),scale_250ms_var(--ease-out-quart),box-shadow_150ms_var(--ease-out)] hover:bg-default focus-visible:focus-ring active:scale-[0.98] data-disabled:status-disabled data-inset:ps-7 motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground";

const menuIndicatorClass =
  "pointer-events-none absolute start-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-muted-foreground";

function ContextMenu({ ...props }: ContextMenuPrimitive.Root.Props) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

function ContextMenuPortal({ ...props }: ContextMenuPrimitive.Portal.Props) {
  return (
    <ContextMenuPrimitive.Portal data-slot="context-menu-portal" {...props} />
  );
}

function ContextMenuTrigger({
  className,
  ...props
}: ContextMenuPrimitive.Trigger.Props) {
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      className={cn("select-none [-webkit-touch-callout:none]", className)}
      {...props}
    />
  );
}

function ContextMenuContent({
  className,
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 2,
  ...props
}: ContextMenuPrimitive.Popup.Props &
  Pick<
    ContextMenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <ContextMenuPrimitive.Popup
          data-slot="context-menu-content"
          className={cn(
            "z-50 flex max-h-(--available-height) max-w-[calc(100svw-2rem)] min-w-[min(--spacing(55),calc(100svw-2rem))] scroll-py-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[min(32px,var(--radius-3xl))] bg-overlay p-1.5 text-sm text-overlay-foreground shadow-overlay outline-none scrollbar-thin motion-popup data-closed:overflow-hidden",
            className,
          )}
          {...props}
        />
      </ContextMenuPrimitive.Positioner>
    </ContextMenuPrimitive.Portal>
  );
}

function ContextMenuGroup({
  className,
  ...props
}: ContextMenuPrimitive.Group.Props) {
  return (
    <ContextMenuPrimitive.Group
      data-slot="context-menu-group"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: ContextMenuPrimitive.GroupLabel.Props & {
  inset?: boolean;
}) {
  return (
    <ContextMenuPrimitive.GroupLabel
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn(
        "w-full px-2 pt-1.5 pb-1 text-start text-xs font-medium text-muted-foreground data-inset:ps-7",
        className,
      )}
      {...props}
    />
  );
}

function ContextMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: ContextMenuPrimitive.Item.Props & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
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

function ContextMenuSub({ ...props }: ContextMenuPrimitive.SubmenuRoot.Props) {
  return (
    <ContextMenuPrimitive.SubmenuRoot data-slot="context-menu-sub" {...props} />
  );
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: ContextMenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean;
}) {
  return (
    <ContextMenuPrimitive.SubmenuTrigger
      data-slot="context-menu-sub-trigger"
      data-inset={inset}
      className={cn(menuItemClass, "pe-7", className)}
      {...props}
    >
      {children}
      <ChevronRightIcon
        data-slot="context-menu-sub-trigger-indicator"
        className="absolute end-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </ContextMenuPrimitive.SubmenuTrigger>
  );
}

function ContextMenuSubContent({
  align = "start",
  alignOffset = 0,
  side = "right",
  sideOffset = 7,
  ...props
}: React.ComponentProps<typeof ContextMenuContent>) {
  return (
    <ContextMenuContent
      data-slot="context-menu-sub-content"
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      {...props}
    />
  );
}

// HeroUI's selection mark, drawn with a stroke dash (see dropdown-menu.tsx).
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
        "size-2.5 [stroke-dashoffset:66] group-data-[checked]/context-menu-item:[stroke-dashoffset:44] group-data-[checked]/context-menu-item:[transition:stroke-dashoffset_100ms_linear] motion-reduce:transition-none!",
        className,
      )}
    >
      <polyline points="1 9 7 14 15 4" />
    </svg>
  );
}

function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  ...props
}: ContextMenuPrimitive.CheckboxItem.Props & {
  inset?: boolean;
}) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      data-inset={inset}
      className={cn(menuItemClass, "ps-7", className)}
      checked={checked}
      {...props}
    >
      <ContextMenuPrimitive.CheckboxItemIndicator
        keepMounted
        data-slot="context-menu-checkbox-item-indicator"
        className={menuIndicatorClass}
      >
        <MenuCheckmark className="transition-all duration-300" />
      </ContextMenuPrimitive.CheckboxItemIndicator>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  );
}

function ContextMenuRadioGroup({
  className,
  ...props
}: ContextMenuPrimitive.RadioGroup.Props) {
  return (
    <ContextMenuPrimitive.RadioGroup
      data-slot="context-menu-radio-group"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function ContextMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: ContextMenuPrimitive.RadioItem.Props & {
  inset?: boolean;
}) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      data-inset={inset}
      className={cn(menuItemClass, "ps-7", className)}
      {...props}
    >
      <ContextMenuPrimitive.RadioItemIndicator
        keepMounted
        data-slot="context-menu-radio-item-indicator"
        className={menuIndicatorClass}
      >
        <MenuCheckmark />
      </ContextMenuPrimitive.RadioItemIndicator>
      {children}
    </ContextMenuPrimitive.RadioItem>
  );
}

function ContextMenuSeparator({
  className,
  ...props
}: ContextMenuPrimitive.Separator.Props) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn(
        "my-1 ms-[3%] h-px w-[94%] shrink-0 bg-separator",
        className,
      )}
      {...props}
    />
  );
}

function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(
        "ms-auto inline-flex h-6 shrink-0 items-center rounded-lg px-2 font-sans text-sm font-medium whitespace-nowrap text-muted-foreground [word-spacing:-0.25rem]",
        className,
      )}
      {...props}
    />
  );
}

export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
};

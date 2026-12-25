"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { cn } from "cn";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

// HeroUI ComboBox + Autocomplete. The input is a HeroUI field (InputGroup) with
// a bare chevron trigger; the popup is the HeroUI list-box popover, 8px below.
// With a search field inside the popup (shadcn's "input in popup" pattern) it
// takes HeroUI Autocomplete's layout and its slower 250ms fluid entrance.
// Multi-select chips are HeroUI `Tag`s (small) in an Autocomplete-style field.
const Combobox = ComboboxPrimitive.Root;

function ComboboxValue({ ...props }: ComboboxPrimitive.Value.Props) {
  return <ComboboxPrimitive.Value data-slot="combobox-value" {...props} />;
}

function ComboboxTrigger({
  className,
  children,
  ...props
}: ComboboxPrimitive.Trigger.Props) {
  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-trigger"
      className={cn(
        "group/combobox-trigger [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronDownIcon className="pointer-events-none size-4 transition-transform duration-150 group-data-popup-open/combobox-trigger:rotate-180 motion-reduce:transition-none" />
    </ComboboxPrimitive.Trigger>
  );
}

function ComboboxClear({ className, ...props }: ComboboxPrimitive.Clear.Props) {
  const t = useTranslations("ui.combobox");
  return (
    <ComboboxPrimitive.Clear
      aria-label={t("clear")}
      data-slot="combobox-clear"
      render={<InputGroupButton variant="ghost" size="icon-xs" />}
      className={cn(
        "size-5 rounded-xl p-1 text-muted-foreground hover:bg-default-hover active:scale-[0.93] md:size-5 [&_svg:not([class*='size-'])]:size-3.5",
        className,
      )}
      {...props}
    >
      <XIcon className="pointer-events-none" />
    </ComboboxPrimitive.Clear>
  );
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  ...props
}: ComboboxPrimitive.Input.Props & {
  showTrigger?: boolean;
  showClear?: boolean;
}) {
  const t = useTranslations("ui.combobox");
  return (
    // Base UI's InputGroup part makes the whole field the popup's anchor, so
    // the popup matches the field's width as HeroUI's does.
    <ComboboxPrimitive.InputGroup
      render={<InputGroup className={cn("w-auto", className)} />}
    >
      <ComboboxPrimitive.Input
        render={<InputGroupInput disabled={disabled} />}
        {...props}
      />
      <InputGroupAddon align="inline-end" className="has-[>button]:pe-1">
        {showTrigger && (
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            render={<ComboboxTrigger />}
            aria-label={t("open")}
            data-slot="input-group-button"
            className="bg-transparent text-field-placeholder group-has-data-[slot=combobox-clear]/input-group:hidden hover:bg-transparent hover:text-field-foreground active:scale-100 active:bg-transparent aria-expanded:bg-transparent data-pressed:bg-transparent"
            disabled={disabled}
          />
        )}
        {showClear && <ComboboxClear disabled={disabled} />}
      </InputGroupAddon>
      {children}
    </ComboboxPrimitive.InputGroup>
  );
}

function ComboboxContent({
  className,
  side = "bottom",
  sideOffset = 8,
  align = "start",
  alignOffset = 0,
  anchor,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<
    ComboboxPrimitive.Positioner.Props,
    "side" | "align" | "sideOffset" | "alignOffset" | "anchor"
  >) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        className="isolate z-50"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          data-chips={!!anchor}
          className={cn(
            "group/combobox-content relative flex max-h-(--available-height) max-w-(--available-width) min-w-(--anchor-width) flex-col overflow-hidden rounded-[min(32px,calc(var(--radius-2xl)+--spacing(1.5)))] bg-overlay text-sm text-overlay-foreground shadow-overlay outline-none motion-listbox has-[>[data-slot=input-group]]:w-(--anchor-width) has-[>[data-slot=input-group]]:pt-2 data-closed:has-[>[data-slot=input-group]]:[animation-timing-function:var(--ease-out-quad)] data-open:has-[>[data-slot=input-group]]:[animation-duration:250ms] data-open:has-[>[data-slot=input-group]]:[animation-timing-function:var(--ease-out-fluid)] *:data-[slot=input-group]:mx-3 *:data-[slot=input-group]:my-1 *:data-[slot=input-group]:w-auto *:data-[slot=input-group]:shrink-0 *:data-[slot=input-group]:shadow-none *:data-[slot=input-group]:[--field-autofill-base:var(--surface)] *:data-[slot=input-group]:[--field-bg:var(--fill)]! *:data-[slot=input-group]:focus-within:focus-field-ring",
            className,
          )}
          {...props}
        />
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

function ComboboxList({ className, ...props }: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn(
        "max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] min-h-0 scroll-py-1 space-y-1 overflow-y-auto overscroll-contain p-1.5 outline-none scrollbar-thin data-empty:p-0",
        className,
      )}
      {...props}
    />
  );
}

// Focus stays in the input, so Base UI marks the active row with
// `data-highlighted` for both pointer and keyboard (and on open, for the
// selected row). It gets HeroUI's hover fill rather than the keyboard ring,
// which would otherwise show on rows the user never navigated to.
function ComboboxItem({
  className,
  children,
  ...props
}: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "group/combobox-item relative flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-2xl py-1.5 ps-2.5 pe-7 text-sm outline-none select-none no-highlight [transition:transform_250ms_var(--ease-out-quart),scale_250ms_var(--ease-out-quart),box-shadow_150ms_var(--ease-out)] active:scale-[0.98] data-disabled:status-disabled data-highlighted:bg-default motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator
        keepMounted
        render={
          <span className="pointer-events-none absolute end-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-default-foreground" />
        }
      >
        <ListBoxCheckmark />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  );
}

// HeroUI's list-box checkmark, drawn with a stroke dash. It only animates when
// several items can be selected; a single pick closes the popup.
function ListBoxCheckmark() {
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
      className="size-2.5 [stroke-dashoffset:66] group-data-[selected]/combobox-item:[stroke-dashoffset:44] [[aria-multiselectable=true]_&]:[transition:stroke-dashoffset_250ms_linear] motion-reduce:transition-none!"
    >
      <polyline points="1 9 7 14 15 4" />
    </svg>
  );
}

function ComboboxGroup({ className, ...props }: ComboboxPrimitive.Group.Props) {
  return (
    <ComboboxPrimitive.Group
      data-slot="combobox-group"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function ComboboxLabel({
  className,
  ...props
}: ComboboxPrimitive.GroupLabel.Props) {
  return (
    <ComboboxPrimitive.GroupLabel
      data-slot="combobox-label"
      className={cn(
        "w-full px-2 pt-1.5 pb-1 text-start text-xs font-medium text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function ComboboxCollection({ ...props }: ComboboxPrimitive.Collection.Props) {
  return (
    <ComboboxPrimitive.Collection data-slot="combobox-collection" {...props} />
  );
}

function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={cn(
        "hidden w-full justify-center px-3 py-4 text-center text-sm text-overlay-foreground/60 group-data-empty/combobox-content:flex",
        className,
      )}
      {...props}
    />
  );
}

function ComboboxSeparator({
  className,
  ...props
}: ComboboxPrimitive.Separator.Props) {
  return (
    <ComboboxPrimitive.Separator
      data-slot="combobox-separator"
      className={cn(
        "ms-[3%] h-px w-[94%] shrink-0 rounded-sm bg-separator",
        className,
      )}
      {...props}
    />
  );
}

function ComboboxChips({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof ComboboxPrimitive.Chips> &
  ComboboxPrimitive.Chips.Props) {
  return (
    <ComboboxPrimitive.Chips
      data-slot="combobox-chips"
      className={cn(
        "flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-field bg-field px-3 py-2 text-sm text-field-foreground shadow-field [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] focus-within:bg-field-focus focus-within:focus-field-ring hover:not-focus-within:bg-field-hover has-aria-invalid:bg-field-focus has-aria-invalid:invalid-field-ring motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function ComboboxChip({
  className,
  children,
  showRemove = true,
  ...props
}: ComboboxPrimitive.Chip.Props & {
  showRemove?: boolean;
}) {
  const t = useTranslations("ui.combobox");
  const id = React.useId();
  return (
    <ComboboxPrimitive.Chip
      data-slot="combobox-chip"
      className={cn(
        "relative inline-flex w-fit items-center gap-1 rounded-xl bg-default px-2 py-0.5 text-xs font-medium whitespace-nowrap text-default-foreground select-none no-highlight [transition:color_100ms_var(--ease-smooth),scale_100ms_var(--ease-smooth),opacity_100ms_var(--ease-smooth),background-color_100ms_var(--ease-smooth),box-shadow_100ms_var(--ease-out)] hover:bg-default-hover outline-none has-disabled:status-disabled focus-visible:focus-ring motion-reduce:transition-none",
        className,
      )}
      {...props}
    >
      <span id={`${id}-value`}>{children}</span>
      {showRemove && (
        <ComboboxPrimitive.ChipRemove
          // "Remove Cat": which one, among several.
          id={`${id}-remove`}
          aria-label={t("removeChip")}
          aria-labelledby={`${id}-remove ${id}-value`}
          className="relative inline-flex size-3 shrink-0 items-center justify-center text-inherit outline-none touch-target focus-visible:focus-ring"
          data-slot="combobox-chip-remove"
        >
          <XIcon className="pointer-events-none size-3" />
        </ComboboxPrimitive.ChipRemove>
      )}
    </ComboboxPrimitive.Chip>
  );
}

function ComboboxChipsInput({
  className,
  ...props
}: ComboboxPrimitive.Input.Props) {
  return (
    <ComboboxPrimitive.Input
      data-slot="combobox-chip-input"
      className={cn(
        "min-w-16 flex-1 bg-transparent text-base outline-none placeholder:text-field-placeholder sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null);
}

export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
};

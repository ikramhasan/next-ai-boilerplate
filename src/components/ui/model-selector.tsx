"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "cn";
import { SearchIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";

// HeroUI Pro Model Selector: a ghost pill trigger (logo, short name, chevron
// that flips when open) that opens a 240px overlay popover 8px above it, end
// aligned, with the HeroUI Select motion (`motion-listbox`). Inside: a
// "Models" title, provider groups with sticky 12px headings, 36px rows with
// 10px corners (concentric with the 16px popover and its 6px padding), a 16px
// logo, the name, an optional soft accent chip, meta text and a checkmark.
// The list fades its scrolled edges over 16px. Under it, the effort slider: a
// 16px track (6px corners) whose fill reaches the thumb's end, 2×4px level
// ticks, a 10×12px thumb, "Faster" / "Smarter" ends, and a description row that
// opens with the level. The Max tone fills it with the primary color and a
// passing sheen; Ultra adds a breathing glow and drifting sparks. Hovering or
// arrowing through rows shows a 192px detail card beside the popover (ratings
// as dots, context window); it glides from row to row. Motion uses HeroUI's
// out-quint curve: 150ms for colors and the card, 200ms between levels.
//
// Composed like shadcn's Select: you write the trigger, groups, rows, detail
// card content and effort control out of the parts below. The root owns the
// selection, effort level, search query and detail card state. A plain root
// is a Base UI Select (focus on the selected row, typeahead); a `searchable`
// root is a Base UI Combobox with `ModelSelectorSearch` inside the popup
// (focus stays in the field, arrows move through the rows). Each
// `ModelSelectorItem` registers its name, group, effort levels and detail card
// with the root, the way Base UI items register with theirs.

export interface ModelSelectorEffortLevel {
  value: string;
  label: string;
  /** Usage note under the slider. */
  description?: string;
  /** Levels that use more of the usage limit. */
  tone?: "max" | "ultra";
}

// What an item tells the root while it is mounted.
interface ItemRecord {
  /** Text of `ModelSelectorItemName`, searched by a searchable root. */
  name: string | undefined;
  /** Text of the group's `ModelSelectorGroupLabel`, also searched. */
  group: string | undefined;
  effortLevels: readonly ModelSelectorEffortLevel[] | undefined;
  defaultEffort: string | undefined;
  /** The item has a `ModelSelectorItemDetail` for the card. */
  hasDetail: boolean;
}

function levelsEqual(
  a: readonly ModelSelectorEffortLevel[] | undefined,
  b: readonly ModelSelectorEffortLevel[] | undefined,
) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((level, i) => {
    const other = b[i];
    return (
      other !== undefined &&
      level.value === other.value &&
      level.label === other.label &&
      level.description === other.description &&
      level.tone === other.tone
    );
  });
}

function recordsEqual(a: ItemRecord, b: ItemRecord) {
  return (
    a.name === b.name &&
    a.group === b.group &&
    a.defaultEffort === b.defaultEffort &&
    a.hasDetail === b.hasDetail &&
    levelsEqual(a.effortLevels, b.effortLevels)
  );
}

function matchesQuery(texts: readonly (string | undefined)[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return texts.some((text) => text?.toLowerCase().includes(q));
}

function resolveEffort(record: ItemRecord | undefined, wanted?: string) {
  const levels = record?.effortLevels ?? [];
  if (levels.length === 0) return wanted;
  if (wanted !== undefined && levels.some((level) => level.value === wanted)) {
    return wanted;
  }
  return record?.defaultEffort ?? levels[0]?.value;
}

interface ModelSelectorContextValue {
  value: string | null;
  searchable: boolean;
  query: string;
  /** A searchable root's query matches no item. */
  noMatch: boolean;
  emptyTitle: string;
  setEmptyTitle: (title: string) => void;
  registerItem: (value: string, record: ItemRecord) => void;
  unregisterItem: (value: string) => void;
  levels: readonly ModelSelectorEffortLevel[];
  effort: string | undefined;
  setEffort: (value: string) => void;
  keyboardNav: boolean;
  setKeyboardNav: (value: boolean) => void;
  detailId: string | null;
  /** The item the card shows; it keeps its last item while it fades out. */
  detailView: { id: string | null; glide: boolean };
  detailVisible: boolean;
  detailCard: HTMLDivElement | null;
  setDetailCard: (card: HTMLDivElement | null) => void;
  showDetail: (id: string) => void;
  hideDetailSoon: () => void;
  hideDetail: () => void;
  keepDetail: () => void;
  reportHighlight: (id: string, highlighted: boolean) => void;
}

const ModelSelectorContext = createContext<ModelSelectorContextValue | null>(
  null,
);

function useModelSelector() {
  const context = use(ModelSelectorContext);
  if (!context) {
    throw new Error("ModelSelector parts must be used within <ModelSelector>.");
  }
  return context;
}

function ModelSelector({
  searchable = false,
  value: valueProp,
  defaultValue,
  onValueChange,
  effort: effortProp,
  defaultEffort,
  onEffortChange,
  open,
  defaultOpen,
  onOpenChange,
  disabled = false,
  children,
}: {
  /** Builds the popup on a Combobox, for a `ModelSelectorSearch` field. */
  searchable?: boolean;
  /** Selected item value. */
  value?: string;
  /** Initial item value when uncontrolled. */
  defaultValue?: string;
  /** Called when the user picks an item. */
  onValueChange?: (value: string) => void;
  /** Selected effort level value. */
  effort?: string;
  /** Initial level when uncontrolled. Defaults to the item's `defaultEffort`. */
  defaultEffort?: string;
  /** Called for each slider step, and when the level falls back because the item lacks it. */
  onEffortChange?: (effort: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  /** `ModelSelectorTrigger` and `ModelSelectorPopover`. */
  children: ReactNode;
}) {
  const [items, setItems] = useState<ReadonlyMap<string, ItemRecord>>(
    () => new Map(),
  );
  // Stable, so items can register from effects without re-running them.
  const [registry] = useState(() => ({
    registerItem: (value: string, record: ItemRecord) =>
      setItems((prev) => {
        const current = prev.get(value);
        if (current && recordsEqual(current, record)) return prev;
        return new Map(prev).set(value, record);
      }),
    unregisterItem: (value: string) =>
      setItems((prev) => {
        if (!prev.has(value)) return prev;
        const next = new Map(prev);
        next.delete(value);
        return next;
      }),
  }));

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const value = valueProp ?? uncontrolledValue ?? null;
  const selected = value === null ? undefined : items.get(value);

  // The level the user last chose. An item without it shows its default
  // level, and switching back restores this one.
  const [preferred, setPreferred] = useState(effortProp ?? defaultEffort);
  const [fallback, setFallback] = useState<string>();
  const [prevEffortProp, setPrevEffortProp] = useState(effortProp);
  if (effortProp !== prevEffortProp) {
    setPrevEffortProp(effortProp);
    if (effortProp !== undefined && effortProp !== fallback) {
      setPreferred(effortProp);
    }
  }
  const effort = resolveEffort(selected, effortProp ?? preferred);

  const setEffort = (next: string) => {
    setPreferred(next);
    setFallback(undefined);
    onEffortChange?.(next);
  };

  const [query, setQuery] = useState("");
  const noMatch =
    searchable &&
    query.trim() !== "" &&
    ![...items.values()].some((item) =>
      matchesQuery([item.name, item.group], query),
    );
  const [emptyTitle, setEmptyTitle] = useState("");

  const [keyboardNav, setKeyboardNav] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailCard, setDetailCard] = useState<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);

  // The card keeps showing its last item while it fades out, and glides
  // (instead of fading in) when it moves from one row to the next.
  const [prevDetailId, setPrevDetailId] = useState(detailId);
  const [detailView, setDetailView] = useState({ id: detailId, glide: false });
  if (prevDetailId !== detailId) {
    setPrevDetailId(detailId);
    if (detailId !== null) {
      setDetailView({ id: detailId, glide: prevDetailId !== null });
    }
  }
  const detailVisible =
    detailId !== null && items.get(detailId)?.hasDetail === true;

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const keepDetail = () => window.clearTimeout(hideTimer.current);
  const showDetail = (id: string) => {
    window.clearTimeout(hideTimer.current);
    setDetailId(id);
  };
  // Leaving a row waits a beat, so the pointer can cross the gap to the card.
  const hideDetail = () => {
    window.clearTimeout(hideTimer.current);
    setDetailId(null);
  };
  const hideDetailSoon = () => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setDetailId(null), 80);
  };
  const reportHighlight = (id: string, highlighted: boolean) => {
    if (!keyboardNav) return;
    if (highlighted) showDetail(id);
    else setDetailId((current) => (current === id ? null : current));
  };

  const handleValueChange = (next: unknown) => {
    if (typeof next !== "string") return;
    setUncontrolledValue(next);
    onValueChange?.(next);
    const record = items.get(next);
    const nextEffort = resolveEffort(record, preferred);
    if (
      nextEffort !== undefined &&
      nextEffort !== effort &&
      (record?.effortLevels?.length ?? 0) > 0
    ) {
      setFallback(nextEffort === preferred ? undefined : nextEffort);
      onEffortChange?.(nextEffort);
    }
  };

  const handleOpenChange = (
    nextOpen: boolean,
    details: { event: Event | undefined },
  ) => {
    window.clearTimeout(hideTimer.current);
    setDetailId(null);
    // Opening from the keyboard shows the card for the focused row.
    // (A keyboard press on the trigger arrives as a click with no detail.)
    const event = details.event;
    setKeyboardNav(
      nextOpen &&
        (event instanceof KeyboardEvent ||
          (event instanceof MouseEvent && event.detail === 0)),
    );
    onOpenChange?.(nextOpen);
  };

  const context: ModelSelectorContextValue = {
    value,
    searchable,
    query,
    noMatch,
    emptyTitle,
    setEmptyTitle,
    registerItem: registry.registerItem,
    unregisterItem: registry.unregisterItem,
    levels: selected?.effortLevels ?? [],
    effort,
    setEffort,
    keyboardNav,
    setKeyboardNav,
    detailId,
    detailView,
    detailVisible,
    detailCard,
    setDetailCard,
    showDetail,
    hideDetailSoon,
    hideDetail,
    keepDetail,
    reportHighlight,
  };

  return (
    <ModelSelectorContext value={context}>
      {searchable ? (
        <ComboboxPrimitive.Root
          value={value}
          onValueChange={handleValueChange}
          inputValue={query}
          onInputValueChange={setQuery}
          autoHighlight
          open={open}
          defaultOpen={defaultOpen}
          onOpenChange={handleOpenChange}
          // The query clears once the popup has closed, so the list doesn't
          // jump back to every item during the exit animation.
          onOpenChangeComplete={(isOpen) => {
            if (!isOpen) setQuery("");
          }}
          disabled={disabled}
        >
          {children}
        </ComboboxPrimitive.Root>
      ) : (
        <SelectPrimitive.Root
          value={value}
          onValueChange={handleValueChange}
          open={open}
          defaultOpen={defaultOpen}
          onOpenChange={handleOpenChange}
          disabled={disabled}
        >
          {children}
        </SelectPrimitive.Root>
      )}
    </ModelSelectorContext>
  );
}

/** Renders `children(value)` with the selected item value, for the trigger. */
function ModelSelectorValue({
  children,
}: {
  children: (value: string | null) => ReactNode;
}) {
  const { value } = useModelSelector();
  return children(value);
}

// HeroUI's 16px chevron, drawn at a 1.5px stroke.
function ModelSelectorChevron({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      data-slot="model-selector-trigger-indicator"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        "size-4 shrink-0 text-muted-foreground transition-[rotate] duration-150 ease-out-quint group-aria-expanded/model-selector-trigger:rotate-180 motion-reduce:transition-none",
        className,
      )}
    >
      <path d="M4.5 6.25 8 9.75l3.5-3.5" />
    </svg>
  );
}

/**
 * The pill button. Renders its children (the selected model, usually through
 * `ModelSelectorValue`), then the chevron. Its accessible name defaults to
 * "Model"; the content is its value.
 */
function ModelSelectorTrigger({
  className,
  size = "default",
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "size"> & {
  /** `sm` fits compact and inline composer toolbars. */
  size?: "default" | "sm";
}) {
  const t = useTranslations("ui.modelSelector");
  const { searchable } = useModelSelector();
  const triggerProps = {
    "data-slot": "model-selector-trigger",
    render: (
      <Button
        aria-label={t("trigger")}
        variant="ghost"
        size={size}
        className={cn(
          "group/model-selector-trigger min-w-0 gap-1.5 ps-2 pe-1.5 font-medium aria-expanded:active:scale-none [&_svg:not([class*='size-'])]:size-4",
          className,
        )}
        {...props}
      />
    ),
  };
  const body = (
    <>
      {children}
      <ModelSelectorChevron className="mx-0!" />
    </>
  );
  return searchable ? (
    <ComboboxPrimitive.Trigger {...triggerProps}>
      {body}
    </ComboboxPrimitive.Trigger>
  ) : (
    <SelectPrimitive.Trigger {...triggerProps}>{body}</SelectPrimitive.Trigger>
  );
}

function ModelSelectorTriggerIcon({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      aria-hidden="true"
      data-slot="model-selector-trigger-icon"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center [&>svg]:mx-0! [&>svg]:size-full!",
        className,
      )}
      {...props}
    />
  );
}

function ModelSelectorTriggerName({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="model-selector-trigger-name"
      className={cn(
        "min-w-0 max-w-(--model-selector-name-max-width,160px) truncate",
        className,
      )}
      {...props}
    />
  );
}

const popupClassName =
  "relative flex max-h-(--available-height) w-(--model-selector-popover-width) max-w-[calc(100vw-1rem)] min-w-0 flex-col rounded-2xl bg-overlay p-1.5 text-sm text-overlay-foreground shadow-overlay outline-none motion-listbox [--model-selector-popover-width:calc(var(--spacing)*60)]";

function ModelSelectorPopover({
  className,
  side = "top",
  align = "end",
  sideOffset = 8,
  alignOffset = 0,
  onKeyDownCapture,
  ...props
}: ComponentProps<"div"> & {
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
}) {
  const { searchable, keyboardNav, setKeyboardNav, hideDetail } =
    useModelSelector();
  // Arrowing through the rows shows the detail card; moving the pointer hides
  // it again until the pointer rests on a row.
  // Captured, since the search field stops the arrow keys from bubbling.
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDownCapture?.(event);
    if (
      event.target instanceof Element &&
      event.target.closest(
        "[data-slot=model-selector-effort], [data-slot=model-selector-section]",
      )
    ) {
      return;
    }
    if (
      ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(
        event.key,
      )
    ) {
      setKeyboardNav(true);
    } else if (
      event.key === "Tab" ||
      (searchable && ["Backspace", "Delete"].includes(event.key))
    ) {
      setKeyboardNav(false);
      hideDetail();
    } else if (event.key.length === 1) {
      // Typing filters with a search field and jumps to a row without one.
      setKeyboardNav(!searchable);
      if (searchable) hideDetail();
    }
  };
  const positioner = {
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding: 12,
    className: "isolate z-50",
  };
  const popupProps = {
    "data-slot": "model-selector-popover",
    "data-keyboard-nav": keyboardNav || undefined,
    className: cn(popupClassName, className),
    onKeyDownCapture: handleKeyDown,
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch") setKeyboardNav(false);
    },
    ...props,
  };
  return searchable ? (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner {...positioner}>
        <ComboboxPrimitive.Popup {...popupProps} />
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  ) : (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner alignItemWithTrigger={false} {...positioner}>
        <SelectPrimitive.Popup {...popupProps} />
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

/** The search field. Needs a `searchable` root. */
function ModelSelectorSearch({
  className,
  placeholder: placeholderProp,
  "aria-label": ariaLabel,
  ...props
}: Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange">) {
  const t = useTranslations("ui.modelSelector");
  const placeholder = placeholderProp ?? t("searchPlaceholder");
  const { searchable, query, noMatch, emptyTitle } = useModelSelector();
  if (!searchable) {
    throw new Error(
      "ModelSelectorSearch must be used within <ModelSelector searchable>.",
    );
  }
  return (
    <InputGroup
      data-slot="model-selector-search"
      variant="secondary"
      className={cn(
        "h-9 shrink-0 [--field-radius:calc(var(--radius-2xl)-var(--spacing)*1.5)] has-[>input:focus-visible]:focus-field-ring",
        className,
      )}
    >
      <InputGroupAddon className="pe-2 text-muted-foreground">
        <SearchIcon />
      </InputGroupAddon>
      <ComboboxPrimitive.Input
        aria-label={ariaLabel ?? placeholder}
        placeholder={placeholder}
        render={<InputGroupInput type="search" />}
        className="h-9 py-0 ps-0 [&::-webkit-search-cancel-button]:appearance-none"
        {...props}
      />
      {query !== "" && (
        <InputGroupAddon align="inline-end" className="pe-1.5">
          <ComboboxPrimitive.Clear
            aria-label={t("clearSearch")}
            render={<InputGroupButton variant="ghost" size="icon-xs" />}
            className="size-6 rounded-xl text-muted-foreground hover:bg-default-hover active:scale-[0.93] md:size-6 [&_svg:not([class*='size-'])]:size-3.5"
          >
            <XIcon />
          </ComboboxPrimitive.Clear>
        </InputGroupAddon>
      )}
      {/* Announces the `ModelSelectorEmptyTitle` while nothing matches. */}
      <span aria-live="polite" className="sr-only">
        {noMatch ? emptyTitle : ""}
      </span>
    </InputGroup>
  );
}

/** The small heading above the list, such as "Models". */
function ModelSelectorTitle({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-title"
      className={cn(
        "px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground [[data-slot=model-selector-search]~&]:pt-2.5",
        className,
      )}
      {...props}
    />
  );
}

/** The scrolling list of groups and items. */
function ModelSelectorList({ className, ...props }: ComponentProps<"div">) {
  const { searchable } = useModelSelector();
  const listProps = {
    "data-slot": "model-selector-list",
    "data-searchable": searchable || undefined,
    className: cn(
      "model-selector-scroll-fade flex min-h-0 shrink flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-1 outline-none scrollbar-thin max-h-(--model-selector-list-max-height) scroll-pt-7.5 scroll-pb-4 [--model-selector-list-max-height:calc(var(--spacing)*83.5)] data-searchable:h-(--model-selector-list-max-height) [[data-slot=model-selector-search]+&]:mt-1",
      className,
    ),
    ...props,
  };
  return searchable ? (
    <ComboboxPrimitive.List {...listProps} />
  ) : (
    <SelectPrimitive.List {...listProps} />
  );
}

/** Shown in a searchable list when the query matches no item. */
function ModelSelectorEmpty({
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  /** Content, or a function of the trimmed query. */
  children?: ReactNode | ((query: string) => ReactNode);
}) {
  const { noMatch, query } = useModelSelector();
  if (!noMatch) return null;
  return (
    <div
      data-slot="model-selector-empty"
      className={cn(
        "flex flex-col items-center gap-1 px-4 pt-6 pb-5 text-center",
        className,
      )}
      {...props}
    >
      {typeof children === "function" ? children(query.trim()) : children}
    </div>
  );
}

/** The empty state's heading; the search field announces it. */
function ModelSelectorEmptyTitle({
  className,
  children,
  ...props
}: ComponentProps<"p">) {
  const { setEmptyTitle } = useModelSelector();
  const ref = useRef<HTMLParagraphElement>(null);
  // Re-reads the text whenever `children` change.
  useLayoutEffect(() => {
    setEmptyTitle(ref.current?.textContent ?? "");
  }, [children, setEmptyTitle]);
  useLayoutEffect(() => () => setEmptyTitle(""), [setEmptyTitle]);
  return (
    <p
      ref={ref}
      data-slot="model-selector-empty-title"
      className={cn("text-sm font-medium text-foreground", className)}
      {...props}
    >
      {children}
    </p>
  );
}

function ModelSelectorEmptyDescription({
  className,
  ...props
}: ComponentProps<"p">) {
  return (
    <p
      data-slot="model-selector-empty-description"
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

interface ModelSelectorGroupContextValue {
  label: string | undefined;
  setLabel: (label: string | undefined) => void;
}

const ModelSelectorGroupContext =
  createContext<ModelSelectorGroupContextValue | null>(null);

function ModelSelectorGroup({ className, ...props }: ComponentProps<"div">) {
  const { searchable } = useModelSelector();
  const [label, setLabel] = useState<string>();
  const groupProps = {
    "data-slot": "model-selector-group",
    // A group whose items are all filtered out disappears.
    className: cn("w-full not-has-[[role=option]]:hidden", className),
    ...props,
  };
  return (
    <ModelSelectorGroupContext value={{ label, setLabel }}>
      {searchable ? (
        <ComboboxPrimitive.Group {...groupProps} />
      ) : (
        <SelectPrimitive.Group {...groupProps} />
      )}
    </ModelSelectorGroupContext>
  );
}

/** Sticky group heading, usually the provider name. A searchable root searches it too. */
function ModelSelectorGroupLabel({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const { searchable } = useModelSelector();
  const setLabel = use(ModelSelectorGroupContext)?.setLabel;
  const ref = useRef<HTMLDivElement>(null);
  // Re-reads the text whenever `children` change.
  useLayoutEffect(() => {
    setLabel?.(ref.current?.textContent ?? undefined);
  }, [children, setLabel]);
  const labelProps = {
    ref,
    "data-slot": "model-selector-group-label",
    className: cn(
      "sticky top-0 z-10 bg-overlay px-2 pt-2.5 pb-1 text-xs font-normal text-muted-foreground",
      className,
    ),
    children,
    ...props,
  };
  return searchable ? (
    <ComboboxPrimitive.GroupLabel {...labelProps} />
  ) : (
    <SelectPrimitive.GroupLabel {...labelProps} />
  );
}

interface ModelSelectorItemContextValue {
  value: string;
  nameId: string;
  badgeId: string;
  descriptionId: string;
  setName: (name: string | undefined) => void;
  setHasBadge: (value: boolean) => void;
  setHasDetail: (value: boolean) => void;
}

const ModelSelectorItemContext =
  createContext<ModelSelectorItemContextValue | null>(null);

function useModelSelectorItem() {
  const context = use(ModelSelectorItemContext);
  if (!context) {
    throw new Error(
      "ModelSelectorItem parts must be used within <ModelSelectorItem>.",
    );
  }
  return context;
}

// Reports the row's highlight to the root, which shows the detail card for
// rows reached with the keyboard.
function ItemHighlight({
  id,
  highlighted,
}: {
  id: string;
  highlighted: boolean;
}) {
  const { reportHighlight } = useModelSelector();
  useEffect(() => {
    reportHighlight(id, highlighted);
  }, [id, highlighted, reportHighlight]);
  return null;
}

// HeroUI's list-box checkmark, drawn with a stroke dash.
function ModelSelectorCheckmark() {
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
      strokeDashoffset={44}
      className="size-2.5"
    >
      <polyline points="1 9 7 14 15 4" />
    </svg>
  );
}

/** A row. Renders its children, then the checkmark. */
function ModelSelectorItem({
  className,
  value,
  disabled,
  effortLevels,
  defaultEffort,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** The value the root selects. */
  value: string;
  /** Shows the item but blocks picking it. */
  disabled?: boolean;
  /** Effort levels from lowest to highest; fewer than two hides the slider. */
  effortLevels?: readonly ModelSelectorEffortLevel[];
  /** Level used when the current level is not in `effortLevels`. */
  defaultEffort?: string;
}) {
  const {
    searchable,
    query,
    registerItem,
    unregisterItem,
    showDetail,
    hideDetailSoon,
    setKeyboardNav,
  } = useModelSelector();
  const group = use(ModelSelectorGroupContext)?.label;
  const nameId = useId();
  const badgeId = useId();
  const descriptionId = useId();
  const [name, setName] = useState<string>();
  const [hasBadge, setHasBadge] = useState(false);
  const [hasDetail, setHasDetail] = useState(false);

  // The item stays mounted (and registered) while a search filters it out, so
  // the slider keeps the selected item's levels.
  useLayoutEffect(() => {
    registerItem(value, {
      name,
      group,
      effortLevels,
      defaultEffort,
      hasDetail,
    });
  }, [
    registerItem,
    value,
    name,
    group,
    effortLevels,
    defaultEffort,
    hasDetail,
  ]);
  useLayoutEffect(() => () => unregisterItem(value), [unregisterItem, value]);

  if (searchable && !matchesQuery([name, group], query)) return null;

  const describedBy =
    [hasBadge && badgeId, hasDetail && descriptionId]
      .filter(Boolean)
      .join(" ") || undefined;

  const itemProps = {
    "data-slot": "model-selector-item",
    "data-model-id": value,
    value,
    disabled,
    "aria-labelledby": name === undefined ? undefined : nameId,
    "aria-describedby": describedBy,
    className: cn(
      "group/model-selector-item relative flex h-9 min-h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-2xl)-var(--spacing)*1.5)] ps-2 pe-7 text-sm outline-none select-none no-highlight [transition:scale_250ms_var(--ease-out-quart),background-color_150ms_var(--ease-out-quint)] active:scale-[0.98] hover:bg-default data-disabled:status-disabled motion-reduce:transition-none in-data-[keyboard-nav]:data-[highlighted]:bg-default in-data-[keyboard-nav]:data-[highlighted]:inset-ring-2 in-data-[keyboard-nav]:data-[highlighted]:inset-ring-focus",
      className,
    ),
    onPointerEnter: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "touch") return;
      setKeyboardNav(false);
      showDetail(value);
    },
    onPointerLeave: hideDetailSoon,
    ...props,
  };
  const indicator = (
    <span className="pointer-events-none absolute end-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-default-foreground">
      <ModelSelectorCheckmark />
    </span>
  );
  const body = (
    <ModelSelectorItemContext
      value={{
        value,
        nameId,
        badgeId,
        descriptionId,
        setName,
        setHasBadge,
        setHasDetail,
      }}
    >
      {children}
    </ModelSelectorItemContext>
  );

  return searchable ? (
    <ComboboxPrimitive.Item
      {...itemProps}
      render={(renderProps, state) => (
        <div {...renderProps}>
          {renderProps.children}
          <ItemHighlight id={value} highlighted={state.highlighted} />
        </div>
      )}
    >
      {body}
      <ComboboxPrimitive.ItemIndicator render={indicator} />
    </ComboboxPrimitive.Item>
  ) : (
    <SelectPrimitive.Item
      {...itemProps}
      render={(renderProps, state) => (
        <div {...renderProps}>
          {renderProps.children}
          <ItemHighlight id={value} highlighted={state.highlighted} />
        </div>
      )}
    >
      {body}
      <SelectPrimitive.ItemIndicator render={indicator} />
    </SelectPrimitive.Item>
  );
}

/** 16px logo. */
function ModelSelectorItemIcon({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      aria-hidden="true"
      data-slot="model-selector-item-icon"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full",
        className,
      )}
      {...props}
    />
  );
}

/** The row's name: its accessible name, typeahead text and search text. */
function ModelSelectorItemName({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const { searchable } = useModelSelector();
  const { nameId, setName } = useModelSelectorItem();
  // Re-reads the text whenever `children` change.
  useLayoutEffect(() => {
    setName(document.getElementById(nameId)?.textContent ?? undefined);
  }, [children, nameId, setName]);
  const nameProps = {
    id: nameId,
    "data-slot": "model-selector-item-name",
    className: cn(
      "min-w-0 flex-1 truncate text-foreground group-data-[selected]/model-selector-item:font-medium",
      className,
    ),
    children,
    ...props,
  };
  // Select's typeahead reads the name through `ItemText`.
  return searchable ? (
    <span {...nameProps} />
  ) : (
    <SelectPrimitive.ItemText render={<span {...nameProps} />} />
  );
}

/** Short soft accent chip after the name, such as "New". */
function ModelSelectorItemBadge(props: ComponentProps<typeof Badge>) {
  const { badgeId, setHasBadge } = useModelSelectorItem();
  useLayoutEffect(() => {
    setHasBadge(true);
    return () => setHasBadge(false);
  }, [setHasBadge]);
  return (
    <Badge
      id={badgeId}
      aria-hidden="true"
      variant="soft"
      color="accent"
      size="sm"
      {...props}
    />
  );
}

/** Small text after the name, such as a price. */
function ModelSelectorItemMeta({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="model-selector-item-meta"
      className={cn("shrink-0 text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

// True inside the screen-reader copy of `ModelSelectorItemDetail`, where the
// purely visual parts (logo, repeated name, dots) are left out.
const ModelSelectorDetailCopyContext = createContext(false);

/**
 * The detail card's content for this row. It shows in `ModelSelectorDetail`
 * while the row is hovered or highlighted, and describes the row to screen
 * readers.
 */
function ModelSelectorItemDetail({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const { detailView, detailCard } = useModelSelector();
  const { value, descriptionId, setHasDetail } = useModelSelectorItem();
  useLayoutEffect(() => {
    setHasDetail(true);
    return () => setHasDetail(false);
  }, [setHasDetail]);
  return (
    <>
      <div
        id={descriptionId}
        data-slot="model-selector-item-description"
        className="sr-only"
      >
        <ModelSelectorDetailCopyContext value={true}>
          {children}
        </ModelSelectorDetailCopyContext>
      </div>
      {detailCard !== null &&
        detailView.id === value &&
        createPortal(
          <div
            inert
            data-slot="model-selector-detail-body"
            className={cn(
              "flex min-h-0 flex-col gap-3 overflow-y-auto",
              className,
            )}
            {...props}
          >
            {children}
          </div>,
          detailCard,
        )}
    </>
  );
}

/**
 * The floating card beside the popover. It shows the hovered or highlighted
 * row's `ModelSelectorItemDetail`, and stays hidden for rows without one.
 */
function ModelSelectorDetail({
  className,
  ...props
}: Omit<ComponentProps<"div">, "children">) {
  const {
    detailId,
    detailView,
    detailVisible,
    detailCard,
    setDetailCard,
    keepDetail,
    hideDetailSoon,
  } = useModelSelector();

  // Line the card up with the row and keep it inside the viewport, on the side
  // of the popover that has room for it.
  useLayoutEffect(() => {
    const card = detailCard;
    const popup = card?.parentElement;
    if (!card || !popup || detailId === null) return;
    const row = popup.querySelector(
      `[data-model-id="${CSS.escape(detailId)}"]`,
    );
    if (!(row instanceof HTMLElement)) return;
    const popupRect = popup.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const style = getComputedStyle(card);
    const gap = Number.parseFloat(
      style.getPropertyValue("--model-selector-detail-gap"),
    );
    const margin = Number.parseFloat(
      style.getPropertyValue("--model-selector-detail-margin"),
    );
    const needed = card.offsetWidth + gap + margin;
    const rtl = style.direction === "rtl";
    const roomRight = window.innerWidth - popupRect.right >= needed;
    const roomLeft = popupRect.left >= needed;
    const [roomEnd, roomStart] = rtl
      ? [roomLeft, roomRight]
      : [roomRight, roomLeft];
    card.dataset.side = roomEnd ? "end" : roomStart ? "start" : "none";
    card.style.setProperty(
      "--model-selector-detail-y",
      `${rowRect.top - popupRect.top}px`,
    );
    card.style.setProperty(
      "--model-selector-detail-min-y",
      `${-popupRect.top}px`,
    );
    card.style.setProperty(
      "--model-selector-detail-max-y",
      `${window.innerHeight - popupRect.top - card.offsetHeight}px`,
    );
  }, [detailCard, detailId, detailView.id]);

  return (
    <div
      ref={setDetailCard}
      aria-hidden="true"
      data-slot="model-selector-detail"
      data-visible={detailVisible || undefined}
      data-glide={(detailVisible && detailView.glide) || undefined}
      onPointerEnter={keepDetail}
      onPointerLeave={hideDetailSoon}
      className={cn(
        "absolute top-0 flex max-h-[calc(100dvh-var(--model-selector-detail-margin)*2)] w-48 flex-col data-[side=none]:hidden rounded-2xl bg-overlay p-3 text-overlay-foreground shadow-overlay",
        className,
      )}
      {...props}
    />
  );
}

function ModelSelectorDetailHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-detail-header"
      className={cn("flex flex-col gap-1", className)}
      {...props}
    />
  );
}

function ModelSelectorDetailTitle({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-detail-title"
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}

function ModelSelectorDetailIcon({
  className,
  ...props
}: ComponentProps<"span">) {
  if (use(ModelSelectorDetailCopyContext)) return null;
  return (
    <span
      aria-hidden="true"
      data-slot="model-selector-detail-icon"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full",
        className,
      )}
      {...props}
    />
  );
}

/** The card's model name. Screen readers hear the row's name instead. */
function ModelSelectorDetailName({
  className,
  ...props
}: ComponentProps<"span">) {
  if (use(ModelSelectorDetailCopyContext)) return null;
  return (
    <span
      aria-hidden="true"
      data-slot="model-selector-detail-name"
      className={cn("min-w-0 text-sm font-semibold text-foreground", className)}
      {...props}
    />
  );
}

function ModelSelectorDetailDescription({
  className,
  ...props
}: ComponentProps<"p">) {
  return (
    <p
      data-slot="model-selector-detail-description"
      className={cn("text-xs text-pretty text-muted-foreground", className)}
      {...props}
    />
  );
}

/** The divided section under the header, for ratings and the context window. */
function ModelSelectorDetailStats({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-detail-stats"
      className={cn(
        "flex flex-col gap-2 border-t border-separator pt-3",
        className,
      )}
      {...props}
    />
  );
}

/** A labelled rating drawn as dots. */
function ModelSelectorDetailRating({
  className,
  value,
  max = 5,
  valueText,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** Filled dots. */
  value: number;
  max?: number;
  /** Read to screen readers after the label. Defaults to "4 of 5". */
  valueText?: string;
}) {
  const t = useTranslations("ui.modelSelector");
  const copy = use(ModelSelectorDetailCopyContext);
  return (
    <div
      data-slot="model-selector-detail-rating"
      className={cn(
        "flex items-center justify-between gap-2 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    >
      <span data-slot="model-selector-detail-rating-label">{children}</span>
      {copy ? (
        <span> {valueText ?? t("ratingValue", { value, max })}</span>
      ) : (
        <span
          data-slot="model-selector-detail-dots"
          className="flex gap-(--model-selector-dot-gap)"
        >
          {Array.from({ length: max }, (_, i) => i + 1).map((dot) => (
            <span
              key={dot}
              data-slot="model-selector-detail-dot"
              data-filled={dot <= value || undefined}
              className="size-(--model-selector-dot-size) rounded-full bg-foreground/15 data-filled:bg-foreground dark:bg-foreground/18 dark:data-filled:bg-foreground"
            />
          ))}
        </span>
      )}
    </div>
  );
}

/** A footnote such as "1M context window"; `<strong>` inside is emphasized. */
function ModelSelectorDetailContext({
  className,
  ...props
}: ComponentProps<"p">) {
  return (
    <p
      data-slot="model-selector-detail-context"
      className={cn(
        "mt-1 text-xs text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground [&_strong]:tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

interface ModelSelectorEffortContextValue {
  levels: readonly ModelSelectorEffortLevel[];
  index: number;
  level: ModelSelectorEffortLevel | undefined;
  endsId: string;
  hasEnds: boolean;
  setHasEnds: (value: boolean) => void;
}

const ModelSelectorEffortContext =
  createContext<ModelSelectorEffortContextValue | null>(null);

function useModelSelectorEffort() {
  const context = use(ModelSelectorEffortContext);
  if (!context) {
    throw new Error(
      "ModelSelectorEffort parts must be used within <ModelSelectorEffort>.",
    );
  }
  return context;
}

/**
 * A block of the app's own controls under the list (and the effort slider),
 * drawn like the effort section: a separator, then its content. Arrow keys
 * inside it stay with its controls instead of moving through the rows.
 */
function ModelSelectorSection({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-section"
      className={cn(
        "flex shrink-0 flex-col gap-2 border-t border-separator px-2 pt-3 pb-2",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The effort slider for the selected item's `effortLevels`. Renders nothing
 * when the item has fewer than two.
 */
function ModelSelectorEffort({
  className,
  disabled,
  children,
  ...props
}: Omit<
  SliderPrimitive.Root.Props,
  | "value"
  | "defaultValue"
  | "min"
  | "max"
  | "step"
  | "orientation"
  | "onValueChange"
  | "onValueCommitted"
>) {
  const { levels, effort, setEffort } = useModelSelector();
  const endsId = useId();
  const [hasEnds, setHasEnds] = useState(false);
  if (levels.length < 2) return null;

  const index = Math.max(
    0,
    levels.findIndex((level) => level.value === effort),
  );
  const level = levels[index];

  return (
    <ModelSelectorEffortContext
      value={{ levels, index, level, endsId, hasEnds, setHasEnds }}
    >
      <SliderPrimitive.Root
        data-slot="model-selector-effort"
        data-effort={level?.value}
        data-tone={level?.tone}
        value={index}
        min={0}
        max={levels.length - 1}
        step={1}
        disabled={disabled}
        onValueChange={(value) => {
          const next =
            levels[typeof value === "number" ? value : (value[0] ?? 0)];
          if (next && next.value !== level?.value) setEffort(next.value);
        }}
        className={cn(
          "flex shrink-0 flex-col border-t border-separator px-2 pt-3 pb-2",
          className,
        )}
        {...props}
      >
        {children}
      </SliderPrimitive.Root>
    </ModelSelectorEffortContext>
  );
}

function ModelSelectorEffortHeader({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="model-selector-effort-header"
      className={cn(
        "flex items-baseline gap-1 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function ModelSelectorEffortLabel(props: SliderPrimitive.Label.Props) {
  return (
    <SliderPrimitive.Label data-slot="model-selector-effort-label" {...props} />
  );
}

/** The current level's label. */
function ModelSelectorEffortValue({
  className,
  ...props
}: Omit<SliderPrimitive.Value.Props, "children">) {
  const { level } = useModelSelectorEffort();
  return (
    <SliderPrimitive.Value
      data-slot="model-selector-effort-value"
      className={cn("font-medium text-foreground", className)}
      {...props}
    >
      {() => level?.label}
    </SliderPrimitive.Value>
  );
}

// Ultra's particles, as [vertical position, delay (s), lifetime (s),
// horizontal position, star?] inside the fill and [side, vertical position,
// delay, lifetime, horizontal position, star?] around the track. Fixed values
// keep server and client renders identical.
const INNER_SPARKS: readonly (readonly [
  number,
  number,
  number,
  number,
  boolean?,
])[] = [
  [0.914, -4.07, 8.14, 0.118],
  [0.328, -1.689, 7.279, 0.736],
  [0.743, -8.117, 8.419, 0.354],
  [0.157, -5.262, 7.559, 0.972, true],
  [0.571, -3.725, 8.698, 0.59],
  [0.985, -1.256, 7.838, 0.208],
  [0.399, -8.011, 8.978, 0.826],
  [0.814, -5.068, 8.117, 0.444, true],
  [0.228, -2.586, 7.257, 0.062],
  [0.642, -0.743, 8.397, 0.68],
];
const OUTER_SPARKS: readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  boolean?,
])[] = [
  [1, 0.328, -1.802, 7.21, 0.868],
  [-1, 0.843, -5.813, 5.919, 0.486],
  [-1, 0.015, -5.448, 7.629, 0.104, true],
  [1, 0.814, -2.828, 6.338, 0.722],
  [-1, 0.358, -1.434, 8.048, 0.34],
  [1, 0.471, -6.151, 6.757, 0.958, true],
  [-1, 0.701, -5.438, 8.467, 0.576],
  [1, 0.127, -2.686, 7.176, 0.194],
  [1, 0.956, -0.626, 5.886, 0.812, true],
  [-1, 0.216, -6.368, 7.595, 0.43],
  [1, 0.613, -3.597, 6.305, 0.048],
  [-1, 0.559, -2.425, 8.014, 0.666, true],
  [1, 0.27, -0.233, 6.724, 0.284],
  [-1, 0.902, -6.465, 8.433, 0.902],
  [-1, 0.074, -3.562, 7.143, 0.521, true],
  [1, 0.755, -1.35, 5.852, 0.139],
];

function EffortSparks({ layer }: { layer: "inner" | "outer" }) {
  const sparks =
    layer === "inner"
      ? INNER_SPARKS.map(([v, delay, life, x, star]) => ({
          side: undefined,
          v,
          delay,
          life,
          x,
          star,
        }))
      : OUTER_SPARKS.map(([side, v, delay, life, x, star]) => ({
          side,
          v,
          delay,
          life,
          x,
          star,
        }));
  return (
    <span
      aria-hidden="true"
      data-slot="model-selector-effort-sparks"
      data-layer={layer}
    >
      {sparks.map((spark) => (
        <span
          key={`${spark.x}-${spark.v}`}
          data-slot="model-selector-effort-spark"
          data-star={spark.star || undefined}
          style={
            {
              "--_side": spark.side,
              "--_v": spark.v,
              "--_delay": spark.delay,
              "--_life": spark.life,
              "--_x": spark.x,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

/**
 * The track: rail, fill (with the Max sheen and Ultra sparks), one tick per
 * level, and the thumb.
 */
function ModelSelectorEffortTrack({
  className,
  showOuterSparks = true,
  ...props
}: Omit<SliderPrimitive.Control.Props, "children"> & {
  /** Shows Ultra's particles and stars outside the track. */
  showOuterSparks?: boolean;
}) {
  const { levels, index, endsId, hasEnds } = useModelSelectorEffort();
  return (
    <SliderPrimitive.Control
      data-slot="model-selector-effort-track"
      className={cn("mt-2.5", className)}
      {...props}
    >
      <span aria-hidden="true" data-slot="model-selector-effort-glow" />
      <SliderPrimitive.Track data-slot="model-selector-effort-rail">
        <SliderPrimitive.Indicator data-slot="model-selector-effort-fill">
          <span aria-hidden="true" data-slot="model-selector-effort-sheen" />
          <EffortSparks layer="inner" />
        </SliderPrimitive.Indicator>
        <div aria-hidden="true" data-slot="model-selector-effort-ticks">
          {levels.map((item, i) => (
            <span
              key={item.value}
              data-slot="model-selector-effort-tick"
              data-filled={i <= index || undefined}
              style={{
                insetInlineStart: `${(i / (levels.length - 1)) * 100}%`,
              }}
            />
          ))}
        </div>
        <SliderPrimitive.Thumb
          data-slot="model-selector-effort-thumb"
          aria-describedby={hasEnds ? endsId : undefined}
          getAriaValueText={(_formatted, value) => {
            const current = levels[value];
            if (!current) return "";
            if (!current.description) return current.label;
            return current.description
              .toLowerCase()
              .includes(current.label.toLowerCase())
              ? current.description
              : `${current.label}, ${current.description}`;
          }}
        />
      </SliderPrimitive.Track>
      {showOuterSparks && <EffortSparks layer="outer" />}
    </SliderPrimitive.Control>
  );
}

/** The row under the track, such as "Faster" and "Smarter". It describes the thumb. */
function ModelSelectorEffortEnds({
  className,
  ...props
}: ComponentProps<"div">) {
  const { endsId, setHasEnds } = useModelSelectorEffort();
  useLayoutEffect(() => {
    setHasEnds(true);
    return () => setHasEnds(false);
  }, [setHasEnds]);
  return (
    <div
      id={endsId}
      aria-hidden="true"
      data-slot="model-selector-effort-ends"
      className={cn(
        "mt-1.5 flex justify-between text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

// HeroUI's 16px info circle (Gravity UI).
function InfoIcon() {
  return (
    <svg
      aria-hidden="true"
      data-slot="model-selector-effort-hint-icon"
      viewBox="0 0 16 16"
      fill="none"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0M15 8A7 7 0 1 1 1 8a7 7 0 0 1 14 0M9 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0m-.25 3.75a.75.75 0 0 0-1.5 0v3a.75.75 0 0 0 1.5 0z"
      />
    </svg>
  );
}

/**
 * The current level's `description` with an info icon. It opens and closes
 * as levels with and without one are picked; renders nothing if no level has
 * one.
 */
function ModelSelectorEffortHint({
  className,
  ...props
}: Omit<ComponentProps<"div">, "children">) {
  const { levels, level } = useModelSelectorEffort();
  const described = levels.filter((item) => item.description);
  if (described.length === 0) return null;
  return (
    <div
      data-slot="model-selector-effort-hint"
      data-empty={!level?.description || undefined}
      aria-hidden={!level?.description || undefined}
      className={className}
      {...props}
    >
      <div data-slot="model-selector-effort-hint-content">
        <p data-slot="model-selector-effort-hint-body">
          <InfoIcon />
          <span data-slot="model-selector-effort-hint-stack">
            {described.map((item) => (
              <span
                key={item.value}
                data-slot="model-selector-effort-hint-text"
                data-active={item.value === level?.value || undefined}
                aria-hidden={item.value !== level?.value || undefined}
              >
                {item.description}
              </span>
            ))}
          </span>
        </p>
      </div>
    </div>
  );
}

export {
  ModelSelector,
  ModelSelectorDetail,
  ModelSelectorDetailContext,
  ModelSelectorDetailDescription,
  ModelSelectorDetailHeader,
  ModelSelectorDetailIcon,
  ModelSelectorDetailName,
  ModelSelectorDetailRating,
  ModelSelectorDetailStats,
  ModelSelectorDetailTitle,
  ModelSelectorEffort,
  ModelSelectorEffortEnds,
  ModelSelectorEffortHeader,
  ModelSelectorEffortHint,
  ModelSelectorEffortLabel,
  ModelSelectorEffortTrack,
  ModelSelectorEffortValue,
  ModelSelectorEmpty,
  ModelSelectorEmptyDescription,
  ModelSelectorEmptyTitle,
  ModelSelectorGroup,
  ModelSelectorGroupLabel,
  ModelSelectorItem,
  ModelSelectorItemBadge,
  ModelSelectorItemDetail,
  ModelSelectorItemIcon,
  ModelSelectorItemMeta,
  ModelSelectorItemName,
  ModelSelectorList,
  ModelSelectorPopover,
  ModelSelectorSearch,
  ModelSelectorSection,
  ModelSelectorTitle,
  ModelSelectorTrigger,
  ModelSelectorTriggerIcon,
  ModelSelectorTriggerName,
  ModelSelectorValue,
};

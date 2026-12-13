"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "cn";
import { SearchIcon, XIcon } from "lucide-react";
import {
  Children,
  type ComponentProps,
  type CSSProperties,
  createContext,
  isValidElement,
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
// Without `ModelSelectorSearch` the popup is a Base UI Select (focus on the
// selected row, typeahead); with it, a Base UI Combobox with its input inside
// the popup (focus stays in the field, arrows move through the rows).

export interface ModelSelectorEffortLevel {
  id: string;
  label: string;
  /** Usage note under the slider. */
  description?: string;
  /** Levels that use more of the usage limit. */
  tone?: "max" | "ultra";
}

export interface ModelSelectorModel {
  id: string;
  /** Full name, shown in the list and the detail card. */
  name: string;
  /** Name in the trigger, such as "Opus 5.5". Keep it part of `name`. */
  shortName?: string;
  /** Groups the list. */
  provider: string;
  /** 16px logo. */
  icon?: ReactNode;
  /** Short label after the name, such as "New". */
  badge?: string;
  /** One line for the detail card. */
  description?: string;
  /** Rating from 1 to 5. */
  intelligence?: number;
  /** Rating from 1 to 5. */
  speed?: number;
  /** Tokens, shown in compact notation such as "1M". */
  contextWindow?: number;
  /** Levels from lowest to highest; fewer than two hides the slider. */
  efforts?: readonly ModelSelectorEffortLevel[];
  /** Level used when the current level is not in `efforts`. */
  defaultEffort?: string;
  /** Shows the model but blocks picking it. */
  isDisabled?: boolean;
}

export interface ModelSelectorLabels {
  trigger: string;
  title: string;
  searchPlaceholder: string;
  clearSearch: string;
  emptyTitle: (query: string) => string;
  emptyHint: string;
  effort: string;
  faster: string;
  smarter: string;
  intelligence: string;
  speed: string;
  rating: (value: number, max: number) => string;
  contextWindow: string;
}

const defaultLabels: ModelSelectorLabels = {
  trigger: "Model",
  title: "Models",
  searchPlaceholder: "Search models",
  clearSearch: "Clear search",
  emptyTitle: (query) => `No models match “${query}”`,
  emptyHint: "Try a model or provider name.",
  effort: "Effort",
  faster: "Faster",
  smarter: "Smarter",
  intelligence: "Intelligence",
  speed: "Speed",
  rating: (value, max) => `${value} of ${max}`,
  contextWindow: "context window",
};

const compactNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const spokenNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  compactDisplay: "long",
  maximumFractionDigits: 2,
});

interface ModelSelectorContextValue {
  models: readonly ModelSelectorModel[];
  selected: ModelSelectorModel | undefined;
  searchable: boolean;
  query: string;
  labels: ModelSelectorLabels;
  effort: string | undefined;
  setEffort: (id: string) => void;
  disabled: boolean;
  keyboardNav: boolean;
  setKeyboardNav: (value: boolean) => void;
  detailId: string | null;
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

function matchesQuery(model: ModelSelectorModel, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    model.name.toLowerCase().includes(q) ||
    model.provider.toLowerCase().includes(q)
  );
}

function resolveEffort(
  model: ModelSelectorModel | undefined,
  wanted: string | undefined,
) {
  const levels = model?.efforts ?? [];
  if (levels.length === 0) return wanted;
  if (wanted !== undefined && levels.some((level) => level.id === wanted)) {
    return wanted;
  }
  return model?.defaultEffort ?? levels[0]?.id;
}

// The popup is a Select unless a `ModelSelectorSearch` is composed somewhere
// under the root, which has to be known before the popup first renders.
function containsSearch(node: ReactNode): boolean {
  let found = false;
  Children.forEach(node, (child) => {
    if (found || !isValidElement<{ children?: ReactNode }>(child)) return;
    if (child.type === ModelSelectorSearch) {
      found = true;
    } else if (child.props.children !== undefined) {
      found = containsSearch(child.props.children);
    }
  });
  return found;
}

function ModelSelector({
  models,
  value: valueProp,
  defaultValue,
  onChange,
  effort: effortProp,
  defaultEffort,
  onEffortChange,
  open,
  defaultOpen,
  onOpenChange,
  labels: labelsProp,
  disabled = false,
  children,
}: {
  /** Models to pick from, in display order. */
  models: readonly ModelSelectorModel[];
  /** Selected model id. */
  value?: string;
  /** Initial model id when uncontrolled. Defaults to the first enabled model. */
  defaultValue?: string;
  /** Called when the user picks a model. */
  onChange?: (value: string) => void;
  /** Selected effort level id. */
  effort?: string;
  /** Initial level id when uncontrolled. Defaults to the model's `defaultEffort`. */
  defaultEffort?: string;
  /** Called for each slider step, and when the level falls back because the model lacks it. */
  onEffortChange?: (effort: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Replaces the visible copy, for example to localize it. */
  labels?: Partial<ModelSelectorLabels>;
  disabled?: boolean;
  /** `ModelSelectorTrigger` and `ModelSelectorPopover`. Defaults to both. */
  children?: ReactNode;
}) {
  const labels = { ...defaultLabels, ...labelsProp };
  const searchable = containsSearch(children);

  const [uncontrolledValue, setUncontrolledValue] = useState(
    () => defaultValue ?? models.find((model) => !model.isDisabled)?.id,
  );
  const value = valueProp ?? uncontrolledValue;
  const selected = models.find((model) => model.id === value);

  // The level the user last chose. A model without it shows its default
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

  const setEffort = (id: string) => {
    setPreferred(id);
    setFallback(undefined);
    onEffortChange?.(id);
  };

  const [query, setQuery] = useState("");
  const [keyboardNav, setKeyboardNav] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);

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
    const model = models.find((item) => item.id === next);
    if (!model || model.isDisabled) return;
    setUncontrolledValue(next);
    onChange?.(next);
    const nextEffort = resolveEffort(model, preferred);
    if (
      nextEffort !== undefined &&
      nextEffort !== effort &&
      (model.efforts?.length ?? 0) > 0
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
    models,
    selected,
    searchable,
    query,
    labels,
    effort,
    setEffort,
    disabled,
    keyboardNav,
    setKeyboardNav,
    detailId,
    showDetail,
    hideDetailSoon,
    hideDetail,
    keepDetail,
    reportHighlight,
  };

  const content = children ?? (
    <>
      <ModelSelectorTrigger />
      <ModelSelectorPopover />
    </>
  );

  return (
    <ModelSelectorContext value={context}>
      {searchable ? (
        <ComboboxPrimitive.Root
          value={value ?? null}
          onValueChange={handleValueChange}
          inputValue={query}
          onInputValueChange={setQuery}
          autoHighlight
          open={open}
          defaultOpen={defaultOpen}
          onOpenChange={handleOpenChange}
          // The query clears once the popup has closed, so the list doesn't
          // jump back to every model during the exit animation.
          onOpenChangeComplete={(isOpen) => {
            if (!isOpen) setQuery("");
          }}
          disabled={disabled}
        >
          {content}
        </ComboboxPrimitive.Root>
      ) : (
        <SelectPrimitive.Root
          value={value ?? null}
          onValueChange={handleValueChange}
          open={open}
          defaultOpen={defaultOpen}
          onOpenChange={handleOpenChange}
          disabled={disabled}
        >
          {content}
        </SelectPrimitive.Root>
      )}
    </ModelSelectorContext>
  );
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

function ModelSelectorTrigger({
  className,
  size = "default",
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "size"> & {
  /** `sm` fits compact and inline composer toolbars. */
  size?: "default" | "sm";
}) {
  const { selected, labels, searchable } = useModelSelector();
  const triggerProps = {
    "data-slot": "model-selector-trigger",
    "aria-label": selected
      ? `${labels.trigger}, ${selected.name}`
      : labels.trigger,
    render: (
      <Button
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
  const body = children ?? (
    <>
      {selected?.icon && (
        <span
          aria-hidden="true"
          data-slot="model-selector-trigger-icon"
          className="inline-flex size-4 shrink-0 items-center justify-center [&>svg]:mx-0! [&>svg]:size-full!"
        >
          {selected.icon}
        </span>
      )}
      <span
        data-slot="model-selector-trigger-name"
        className="min-w-0 max-w-(--model-selector-name-max-width,160px) truncate"
      >
        {selected ? (selected.shortName ?? selected.name) : labels.trigger}
      </span>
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

const popupClassName =
  "relative flex max-h-(--available-height) w-(--model-selector-popover-width) max-w-[calc(100vw-1rem)] min-w-0 flex-col rounded-2xl bg-overlay p-1.5 text-sm text-overlay-foreground shadow-overlay outline-none motion-listbox [--model-selector-popover-width:calc(var(--spacing)*60)]";

function ModelSelectorPopover({
  className,
  side = "top",
  align = "end",
  sideOffset = 8,
  alignOffset = 0,
  children,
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
  const content = children ?? (
    <>
      <ModelSelectorList />
      <ModelSelectorEffort />
      <ModelSelectorDetail />
    </>
  );
  // Arrowing through the rows shows the detail card; moving the pointer hides
  // it again until the pointer rests on a row.
  // Captured, since the search field stops the arrow keys from bubbling.
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDownCapture?.(event);
    if (
      event.target instanceof Element &&
      event.target.closest("[data-slot=model-selector-effort]")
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
        <ComboboxPrimitive.Popup {...popupProps}>
          {content}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  ) : (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner alignItemWithTrigger={false} {...positioner}>
        <SelectPrimitive.Popup {...popupProps}>{content}</SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  );
}

function ModelSelectorSearch({
  className,
  ...props
}: Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange">) {
  const { labels, query, models } = useModelSelector();
  const noMatch =
    query.trim() !== "" && !models.some((model) => matchesQuery(model, query));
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
        aria-label={labels.searchPlaceholder}
        placeholder={labels.searchPlaceholder}
        render={<InputGroupInput type="search" />}
        className="h-9 py-0 ps-0 [&::-webkit-search-cancel-button]:appearance-none"
        {...props}
      />
      {query !== "" && (
        <InputGroupAddon align="inline-end" className="pe-1.5">
          <ComboboxPrimitive.Clear
            aria-label={labels.clearSearch}
            render={<InputGroupButton variant="ghost" size="icon-xs" />}
            className="size-6 rounded-xl text-muted-foreground hover:bg-default-hover active:scale-[0.93] md:size-6 [&_svg:not([class*='size-'])]:size-3.5"
          >
            <XIcon />
          </ComboboxPrimitive.Clear>
        </InputGroupAddon>
      )}
      <span aria-live="polite" className="sr-only">
        {noMatch ? labels.emptyTitle(query.trim()) : ""}
      </span>
    </InputGroup>
  );
}

function ModelSelectorList({
  className,
  title,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  /** Text above the list. `null` removes it. Defaults to "Models". */
  title?: ReactNode;
  /** Groups and items. Groups the models by provider when empty. */
  children?: ReactNode;
}) {
  const { models, searchable, query, labels } = useModelSelector();
  const noMatch =
    searchable &&
    query.trim() !== "" &&
    !models.some((model) => matchesQuery(model, query));

  const providers: { provider: string; models: ModelSelectorModel[] }[] = [];
  if (children === undefined) {
    for (const model of models) {
      const group = providers.find((item) => item.provider === model.provider);
      if (group) group.models.push(model);
      else providers.push({ provider: model.provider, models: [model] });
    }
  }
  const items =
    children ??
    providers.map((group) => (
      <ModelSelectorGroup key={group.provider} title={group.provider}>
        {group.models.map((model) => (
          <ModelSelectorItem key={model.id} model={model} />
        ))}
      </ModelSelectorGroup>
    ));

  const listProps = {
    "data-slot": "model-selector-list",
    "data-searchable": searchable || undefined,
    className: cn(
      "model-selector-scroll-fade flex min-h-0 shrink flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-1 outline-none scrollbar-thin max-h-(--model-selector-list-max-height) scroll-pt-7.5 scroll-pb-4 [--model-selector-list-max-height:calc(var(--spacing)*83.5)] data-searchable:h-(--model-selector-list-max-height)",
      searchable && title === null && "mt-1",
      className,
    ),
    ...props,
  };
  const body = (
    <>
      {items}
      {noMatch && (
        <div
          data-slot="model-selector-empty"
          className="flex flex-col items-center gap-1 px-4 pt-6 pb-5 text-center"
        >
          <p
            data-slot="model-selector-empty-title"
            className="text-sm font-medium text-foreground"
          >
            {labels.emptyTitle(query.trim())}
          </p>
          <p
            data-slot="model-selector-empty-hint"
            className="text-xs text-muted-foreground"
          >
            {labels.emptyHint}
          </p>
        </div>
      )}
    </>
  );
  return (
    <>
      {title !== null && (
        <div
          data-slot="model-selector-title"
          className="px-2 pt-1.5 pb-0.5 text-xs font-medium text-muted-foreground [[data-slot=model-selector-search]~&]:pt-2.5"
        >
          {title ?? labels.title}
        </div>
      )}
      {searchable ? (
        <ComboboxPrimitive.List {...listProps}>{body}</ComboboxPrimitive.List>
      ) : (
        <SelectPrimitive.List {...listProps}>{body}</SelectPrimitive.List>
      )}
    </>
  );
}

function ModelSelectorGroup({
  className,
  title,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  /** Sticky heading, usually the provider name. */
  title?: ReactNode;
}) {
  const { searchable } = useModelSelector();
  const groupProps = {
    "data-slot": "model-selector-group",
    // A group whose models are all filtered out disappears.
    className: cn("w-full not-has-[[role=option]]:hidden", className),
    ...props,
  };
  const labelProps = {
    "data-slot": "model-selector-group-title",
    className:
      "sticky top-0 z-10 bg-overlay px-2 pt-2.5 pb-1 text-xs font-normal text-muted-foreground",
  };
  return searchable ? (
    <ComboboxPrimitive.Group {...groupProps}>
      {title !== undefined && (
        <ComboboxPrimitive.GroupLabel {...labelProps}>
          {title}
        </ComboboxPrimitive.GroupLabel>
      )}
      {children}
    </ComboboxPrimitive.Group>
  ) : (
    <SelectPrimitive.Group {...groupProps}>
      {title !== undefined && (
        <SelectPrimitive.GroupLabel {...labelProps}>
          {title}
        </SelectPrimitive.GroupLabel>
      )}
      {children}
    </SelectPrimitive.Group>
  );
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

function ModelSelectorItem({
  className,
  model,
  children,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  /** One of the root's `models`. */
  model: ModelSelectorModel;
  /** Shown after the name, such as a price. */
  children?: ReactNode;
}) {
  const {
    searchable,
    query,
    labels,
    showDetail,
    hideDetailSoon,
    setKeyboardNav,
  } = useModelSelector();
  const nameId = useId();
  const descriptionId = useId();
  if (searchable && !matchesQuery(model, query)) return null;

  // Each row describes its model to screen readers; the logo, chip and detail
  // card are hidden from them.
  const description = [
    model.badge && `${model.badge}.`,
    model.description &&
      (/[.!?]$/.test(model.description)
        ? model.description
        : `${model.description}.`),
    model.intelligence !== undefined &&
      `${labels.intelligence} ${labels.rating(model.intelligence, 5)}.`,
    model.speed !== undefined &&
      `${labels.speed} ${labels.rating(model.speed, 5)}.`,
    model.contextWindow !== undefined &&
      `${spokenNumber.format(model.contextWindow)} ${labels.contextWindow}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const itemProps = {
    "data-slot": "model-selector-item",
    "data-model-id": model.id,
    value: model.id,
    disabled: model.isDisabled,
    "aria-labelledby": nameId,
    "aria-describedby": description ? descriptionId : undefined,
    className: cn(
      "group/model-selector-item relative flex h-9 min-h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-2xl)-var(--spacing)*1.5)] ps-2 pe-7 text-sm outline-none select-none no-highlight [transition:scale_250ms_var(--ease-out-quart),background-color_150ms_var(--ease-out-quint)] active:scale-[0.98] hover:bg-default data-disabled:status-disabled motion-reduce:transition-none in-data-[keyboard-nav]:data-[highlighted]:bg-default in-data-[keyboard-nav]:data-[highlighted]:inset-ring-2 in-data-[keyboard-nav]:data-[highlighted]:inset-ring-focus",
      className,
    ),
    onPointerEnter: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "touch") return;
      setKeyboardNav(false);
      showDetail(model.id);
    },
    onPointerLeave: hideDetailSoon,
    ...props,
  };

  const body = (
    <>
      <span
        aria-hidden="true"
        data-slot="model-selector-item-icon"
        className="inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full"
      >
        {model.icon}
      </span>
      <span
        id={nameId}
        data-slot="model-selector-item-name"
        className="min-w-0 flex-1 truncate text-foreground group-data-[selected]/model-selector-item:font-medium"
      >
        {model.name}
      </span>
      {model.badge && (
        <Badge aria-hidden="true" variant="soft" color="accent" size="sm">
          {model.badge}
        </Badge>
      )}
      {children !== undefined && (
        <span
          data-slot="model-selector-item-meta"
          className="shrink-0 text-xs text-muted-foreground"
        >
          {children}
        </span>
      )}
      {description && (
        <span
          id={descriptionId}
          data-slot="model-selector-item-description"
          className="sr-only"
        >
          {description}
        </span>
      )}
    </>
  );
  const indicator = (
    <span className="pointer-events-none absolute end-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-default-foreground">
      <ModelSelectorCheckmark />
    </span>
  );

  return searchable ? (
    <ComboboxPrimitive.Item
      {...itemProps}
      render={(renderProps, state) => (
        <div {...renderProps}>
          {renderProps.children}
          <ItemHighlight id={model.id} highlighted={state.highlighted} />
        </div>
      )}
    >
      {body}
      <ComboboxPrimitive.ItemIndicator render={indicator} />
    </ComboboxPrimitive.Item>
  ) : (
    <SelectPrimitive.Item
      {...itemProps}
      label={model.name}
      render={(renderProps, state) => (
        <div {...renderProps}>
          {renderProps.children}
          <ItemHighlight id={model.id} highlighted={state.highlighted} />
        </div>
      )}
    >
      {body}
      <SelectPrimitive.ItemIndicator render={indicator} />
    </SelectPrimitive.Item>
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

function ModelSelectorEffort({
  className,
  showOuterSparks = true,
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
  | "children"
> & {
  /** Shows Ultra's particles and stars outside the track. */
  showOuterSparks?: boolean;
  /** Replaces the "Faster" / "Smarter" row, which describes the slider. `null` removes it. */
  children?: ReactNode;
}) {
  const { selected, effort, setEffort, labels } = useModelSelector();
  const endsId = useId();
  const levels = selected?.efforts ?? [];
  if (levels.length < 2) return null;

  const index = Math.max(
    0,
    levels.findIndex((level) => level.id === effort),
  );
  const level = levels[index];
  const described = levels.filter((item) => item.description);
  const ends =
    children === undefined ? (
      <>
        <span data-slot="model-selector-effort-end">{labels.faster}</span>
        <span data-slot="model-selector-effort-end">{labels.smarter}</span>
      </>
    ) : (
      children
    );

  return (
    <SliderPrimitive.Root
      data-slot="model-selector-effort"
      data-effort={level?.id}
      data-tone={level?.tone}
      value={index}
      min={0}
      max={levels.length - 1}
      step={1}
      disabled={disabled}
      onValueChange={(value) => {
        const next =
          levels[typeof value === "number" ? value : (value[0] ?? 0)];
        if (next && next.id !== level?.id) setEffort(next.id);
      }}
      className={cn(
        "flex shrink-0 flex-col border-t border-separator px-2 pt-3 pb-2",
        className,
      )}
      {...props}
    >
      <div
        data-slot="model-selector-effort-header"
        className="flex items-baseline gap-1 text-xs text-muted-foreground"
      >
        <SliderPrimitive.Label data-slot="model-selector-effort-label">
          {labels.effort}
        </SliderPrimitive.Label>
        <SliderPrimitive.Value
          data-slot="model-selector-effort-value"
          className="font-medium text-foreground"
        >
          {() => level?.label}
        </SliderPrimitive.Value>
      </div>
      <div
        data-slot="model-selector-effort-body"
        className="mt-2.5 flex flex-col gap-1.5"
      >
        <SliderPrimitive.Control data-slot="model-selector-effort-track">
          <span aria-hidden="true" data-slot="model-selector-effort-glow" />
          <SliderPrimitive.Track data-slot="model-selector-effort-rail">
            <SliderPrimitive.Indicator data-slot="model-selector-effort-fill">
              <span
                aria-hidden="true"
                data-slot="model-selector-effort-sheen"
              />
              <EffortSparks layer="inner" />
            </SliderPrimitive.Indicator>
            <div aria-hidden="true" data-slot="model-selector-effort-ticks">
              {levels.map((item, i) => (
                <span
                  key={item.id}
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
              aria-describedby={ends === null ? undefined : endsId}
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
        {ends !== null && (
          <div
            id={endsId}
            aria-hidden="true"
            data-slot="model-selector-effort-ends"
            className="flex justify-between text-xs text-muted-foreground"
          >
            {ends}
          </div>
        )}
      </div>
      {described.length > 0 && (
        <div
          data-slot="model-selector-effort-hint"
          data-empty={!level?.description || undefined}
          aria-hidden={!level?.description || undefined}
        >
          <div data-slot="model-selector-effort-hint-content">
            <p data-slot="model-selector-effort-hint-body">
              <InfoIcon />
              <span data-slot="model-selector-effort-hint-stack">
                {described.map((item) => (
                  <span
                    key={item.id}
                    data-slot="model-selector-effort-hint-text"
                    data-active={item.id === level?.id || undefined}
                    aria-hidden={item.id !== level?.id || undefined}
                  >
                    {item.description}
                  </span>
                ))}
              </span>
            </p>
          </div>
        </div>
      )}
    </SliderPrimitive.Root>
  );
}

function RatingDots({ value }: { value: number }) {
  return (
    <span
      data-slot="model-selector-detail-dots"
      className="flex gap-(--model-selector-dot-gap)"
    >
      {[1, 2, 3, 4, 5].map((dot) => (
        <span
          key={dot}
          data-slot="model-selector-detail-dot"
          data-filled={dot <= value || undefined}
          className="size-(--model-selector-dot-size) rounded-full bg-foreground/15 data-filled:bg-foreground dark:bg-foreground/18 dark:data-filled:bg-foreground"
        />
      ))}
    </span>
  );
}

function DefaultDetailBody({
  model,
  labels,
}: {
  model: ModelSelectorModel;
  labels: ModelSelectorLabels;
}) {
  const ratings = [
    { label: labels.intelligence, value: model.intelligence },
    { label: labels.speed, value: model.speed },
  ].filter(
    (rating): rating is { label: string; value: number } =>
      rating.value !== undefined,
  );
  if (
    !model.description &&
    ratings.length === 0 &&
    model.contextWindow === undefined
  ) {
    return null;
  }
  return (
    <>
      <div
        data-slot="model-selector-detail-header"
        className="flex flex-col gap-1"
      >
        <div
          data-slot="model-selector-detail-title"
          className="flex items-center gap-2"
        >
          {model.icon && (
            <span
              data-slot="model-selector-detail-icon"
              className="inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full"
            >
              {model.icon}
            </span>
          )}
          <span
            data-slot="model-selector-detail-name"
            className="min-w-0 text-sm font-semibold text-foreground"
          >
            {model.name}
          </span>
        </div>
        {model.description && (
          <p
            data-slot="model-selector-detail-description"
            className="text-xs text-pretty text-muted-foreground"
          >
            {model.description}
          </p>
        )}
      </div>
      {(ratings.length > 0 || model.contextWindow !== undefined) && (
        <div
          data-slot="model-selector-detail-ratings"
          className="flex flex-col gap-2 border-t border-separator pt-3"
        >
          {ratings.map((rating) => (
            <div
              key={rating.label}
              data-slot="model-selector-detail-rating"
              className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
            >
              <span data-slot="model-selector-detail-rating-label">
                {rating.label}
              </span>
              <RatingDots value={rating.value} />
            </div>
          ))}
          {model.contextWindow !== undefined && (
            <p
              data-slot="model-selector-detail-context"
              className="mt-1 text-xs text-muted-foreground"
            >
              <strong className="font-medium text-foreground tabular-nums">
                {compactNumber.format(model.contextWindow)}
              </strong>{" "}
              {labels.contextWindow}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function ModelSelectorDetail({
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  /** Card content for a model; return `null` to keep the card hidden for it. */
  children?: (values: {
    model: ModelSelectorModel;
    defaultChildren: ReactNode;
  }) => ReactNode;
}) {
  const { models, labels, detailId, keepDetail, hideDetailSoon } =
    useModelSelector();
  const ref = useRef<HTMLDivElement>(null);

  // The card keeps showing its last model while it fades out, and glides
  // (instead of fading in) when it moves from one row to the next.
  const [prevId, setPrevId] = useState(detailId);
  const [view, setView] = useState({ id: detailId, glide: false });
  if (prevId !== detailId) {
    setPrevId(detailId);
    if (detailId !== null) setView({ id: detailId, glide: prevId !== null });
  }

  const model = models.find((item) => item.id === view.id);
  const defaultChildren = model ? (
    <DefaultDetailBody model={model} labels={labels} />
  ) : null;
  const hasDefault =
    model !== undefined &&
    (model.description !== undefined ||
      model.intelligence !== undefined ||
      model.speed !== undefined ||
      model.contextWindow !== undefined);
  const content = model
    ? children
      ? children({
          model,
          defaultChildren: hasDefault ? defaultChildren : null,
        })
      : hasDefault
        ? defaultChildren
        : null
    : null;
  const visible =
    detailId !== null && content !== null && content !== undefined;

  // Line the card up with the row and keep it inside the viewport, on the side
  // of the popover that has room for it.
  useLayoutEffect(() => {
    const card = ref.current;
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
  }, [detailId, view.id]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-slot="model-selector-detail"
      data-visible={visible || undefined}
      data-glide={(visible && view.glide) || undefined}
      onPointerEnter={keepDetail}
      onPointerLeave={hideDetailSoon}
      className={cn(
        "absolute top-0 flex max-h-[calc(100dvh-var(--model-selector-detail-margin)*2)] w-48 flex-col rounded-2xl bg-overlay p-3 text-overlay-foreground shadow-overlay",
        className,
      )}
      {...props}
    >
      {content !== null && content !== undefined && (
        <div
          key={view.id}
          inert
          data-slot="model-selector-detail-body"
          className="flex min-h-0 flex-col gap-3 overflow-y-auto"
        >
          {content}
        </div>
      )}
    </div>
  );
}

export {
  ModelSelector,
  ModelSelectorDetail,
  ModelSelectorEffort,
  ModelSelectorGroup,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorPopover,
  ModelSelectorSearch,
  ModelSelectorTrigger,
};

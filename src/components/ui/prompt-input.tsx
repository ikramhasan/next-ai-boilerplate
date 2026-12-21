"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { cn } from "cn";
import {
  ArrowUpIcon,
  EllipsisIcon,
  FileTextIcon,
  GripVerticalIcon,
  PaperclipIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { ScrollBar } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useEarlyInput } from "@/hooks/use-early-input";

// HeroUI Pro PromptInput: the chat composer.
//
// Shell: a borderless `field` card (fill in the secondary variant), 16px
// radius, no shadow or focus ring. The textarea is 14px/20px (16px below
// `sm`) with 12px insets, starts at 56px and grows with its text up to
// `maxHeight` (240px), animating its height over 100ms; it sits on a 56px
// bottom margin that holds the absolute toolbar (12px from the edges, 8px
// gaps, 36px tertiary actions and a 36px primary send button).
//
// Layouts: `compact` starts as a 48px pill (24px radius) with 32px buttons
// beside a one-line field and turns into the stacked card (16px radius, 112px
// minimum) once the text wraps, has a newline or attachments arrive; it stays
// open until the text is cleared. `inline` keeps that one-row grid and lets
// the field grow inside it, rounding to 16px once it wraps. The radius and
// minimum height animate over 200ms.
//
// Run state: `submitted` shows a spinner and `streaming` a stop square, both
// pressing `onStop`; `error` turns the button red with an X. While running the
// field is locked (50% opacity) and the shell drops to 95% opacity.
//
// Dropping files on the shell (when `onFilesAdded` is set) tints it
// `primary-soft` with a 1px primary ring. The queue is a card of 40px rows
// (28px grip, 14px icons, 12px two-line text, 1px half-opacity dividers) whose
// actions show on hover; rows reorder by dragging the grip or with its arrow
// keys. Token input renders @mentions and /commands as 6px-radius
// `primary-soft` pills in a contenteditable field, with a caret-anchored
// suggestion list.

type PromptInputStatus = "ready" | "submitted" | "streaming" | "error";
type PromptInputLayout = "stacked" | "compact" | "inline";
type PromptInputSize = "sm" | "md" | "lg";
type PromptInputVariant = "primary" | "secondary";

interface PromptInputContextValue {
  value: string;
  setValue: (value: string) => void;
  onSubmit: (() => void) | undefined;
  onStop: (() => void) | undefined;
  status: PromptInputStatus;
  running: boolean;
  disabled: boolean;
  lockInputOnRun: boolean;
  allowSubmitWhileRunning: boolean;
  maxHeight: number | string;
  size: PromptInputSize;
  variant: PromptInputVariant;
  layout: PromptInputLayout;
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  hasAttachments: boolean;
  setHasAttachments: (hasAttachments: boolean) => void;
  inputRef: RefObject<HTMLElement | null>;
  filesEnabled: boolean;
  addFiles: (files: File[]) => void;
  openFilePicker: () => void;
}

const PromptInputContext = createContext<PromptInputContextValue | null>(null);

function usePromptInput() {
  const context = use(PromptInputContext);
  if (!context) {
    throw new Error("PromptInput parts must be used inside <PromptInput>.");
  }
  return context;
}

function isRunning(status: PromptInputStatus) {
  return status === "submitted" || status === "streaming";
}

// The composer renders as a single row: always for `inline`, and for
// `compact` until it expands.
function isRow({ layout, expanded, hasAttachments }: PromptInputContextValue) {
  return (
    layout === "inline" ||
    (layout === "compact" && !expanded && !hasAttachments)
  );
}

function PromptInput({
  value: valueProp,
  defaultValue = "",
  onValueChange,
  onSubmit,
  onStop,
  status = "ready",
  disabled = false,
  lockInputOnRun = true,
  allowSubmitWhileRunning = false,
  maxHeight = 240,
  size = "md",
  variant = "primary",
  layout = "stacked",
  onFilesAdded,
  accept,
  className,
  style,
  children,
  ...props
}: Omit<ComponentProps<"div">, "defaultValue" | "onSubmit"> & {
  /** Controlled prompt text. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Enter (without Shift) or the send button. */
  onSubmit?: () => void;
  /** The send button while `submitted` or `streaming`. */
  onStop?: () => void;
  status?: PromptInputStatus;
  disabled?: boolean;
  /** Disable the field and actions while `submitted` or `streaming`. */
  lockInputOnRun?: boolean;
  /** Let Enter and the send button submit while a run is in progress. */
  allowSubmitWhileRunning?: boolean;
  /** Maximum field height before it scrolls (px or a CSS length). */
  maxHeight?: number | string;
  size?: PromptInputSize;
  variant?: PromptInputVariant;
  layout?: PromptInputLayout;
  /** Enables dropping files on the shell and `PromptInputAttach`. */
  onFilesAdded?: (files: File[]) => void;
  /** File types the picker accepts, as for `<input type="file">`. */
  accept?: string;
}) {
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [expanded, setExpanded] = useState(false);
  const [hasAttachments, setHasAttachments] = useState(false);
  const inputRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const value = valueProp ?? uncontrolledValue;
  const running = isRunning(status);
  const expandedShown = layout !== "stacked" && expanded;
  const addFiles = (files: File[]) => {
    if (files.length > 0) onFilesAdded?.(files);
  };

  // Read in render as these locals, never as `context.*`: the context holds
  // refs, and the React Compiler does not compile a render that reads an
  // object holding refs.
  const context: PromptInputContextValue = {
    value,
    setValue: (next) => {
      if (valueProp === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    onSubmit,
    onStop,
    status,
    running,
    disabled,
    lockInputOnRun,
    allowSubmitWhileRunning,
    maxHeight,
    size,
    variant,
    layout,
    expanded: expandedShown,
    setExpanded,
    hasAttachments,
    setHasAttachments,
    inputRef,
    filesEnabled: onFilesAdded !== undefined,
    addFiles,
    openFilePicker: () => fileInputRef.current?.click(),
  };

  return (
    <PromptInputContext value={context}>
      <div
        data-slot="prompt-input"
        data-layout={layout}
        data-size={size}
        data-status={status}
        data-variant={variant}
        data-expanded={expandedShown || undefined}
        data-disabled={disabled || undefined}
        data-pending={running || undefined}
        style={
          {
            "--prompt-input-max-height":
              typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight,
            ...style,
          } as React.CSSProperties
        }
        className={cn(
          "group/prompt-input relative w-full data-disabled:opacity-60 has-[>[data-slot=prompt-input-queue]]:flex has-[>[data-slot=prompt-input-queue]]:flex-col has-[>[data-slot=prompt-input-queue]]:gap-2 has-[>[data-slot=prompt-input-queue]]:overflow-x-hidden",
          className,
        )}
        {...props}
      >
        {onFilesAdded ? (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={accept}
            tabIndex={-1}
            aria-hidden
            className="hidden"
            onChange={(event) => {
              addFiles(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
        ) : null}
        {children}
      </div>
    </PromptInputContext>
  );
}

function hasDraggedFiles(event: React.DragEvent) {
  return event.dataTransfer.types.includes("Files");
}

// Clicking the card's empty space focuses the field, as in HeroUI.
const SHELL_CLICK_EXCLUDE =
  'button, a, input, select, textarea, [contenteditable], [role="button"], [data-slot="prompt-input-toolbar"], [data-slot="prompt-input-queue"], [data-slot="attachment"]';

function PromptInputShell({
  className,
  onClick,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...props
}: ComponentProps<"div">) {
  const context = usePromptInput();
  const { layout, variant, expanded, hasAttachments } = context;
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const acceptsFiles = context.filesEnabled && !context.disabled;
  const row = isRow(context);

  return (
    <div
      data-slot="prompt-input-shell"
      data-dragging={dragging || undefined}
      onClick={(event) => {
        onClick?.(event);
        const target = event.target as HTMLElement;
        if (!context.disabled && !target.closest(SHELL_CLICK_EXCLUDE)) {
          context.inputRef.current?.focus();
        }
      }}
      onDragEnter={(event) => {
        onDragEnter?.(event);
        if (!acceptsFiles || !hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        onDragOver?.(event);
        if (!acceptsFiles || !hasDraggedFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        onDragLeave?.(event);
        if (!acceptsFiles || !hasDraggedFiles(event)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        onDrop?.(event);
        if (!acceptsFiles || !hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        context.addFiles(Array.from(event.dataTransfer.files));
      }}
      className={cn(
        "relative flex w-full cursor-text flex-col overflow-hidden rounded-2xl border-(length:--field-border-width) border-field-border [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),box-shadow_150ms_var(--ease-out)] group-data-disabled/prompt-input:cursor-not-allowed group-data-pending/prompt-input:opacity-95 motion-reduce:transition-[background-color,border-color,box-shadow]",
        variant === "primary"
          ? "bg-field group-focus-within/prompt-input:border-field-border-focus group-focus-within/prompt-input:bg-field-focus hover:not-focus-within:border-field-border-hover"
          : "bg-fill group-focus-within/prompt-input:border-field-border-focus hover:not-focus-within:bg-fill-hover",
        layout !== "stacked" &&
          "[transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth),border-radius_200ms_var(--ease-out),box-shadow_150ms_var(--ease-out),min-height_200ms_var(--ease-out)]",
        row &&
          "grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_minmax(3rem,auto)] rounded-3xl [grid-template-areas:'attachments_attachments_attachments'_'start_input_end']",
        layout === "inline" && (expanded || hasAttachments) && "rounded-2xl",
        layout === "compact" && !row && "min-h-28",
        "data-[dragging]:border-dotted data-[dragging]:border-primary data-[dragging]:bg-primary-soft data-[dragging]:shadow-[0_0_0_1px_var(--primary)]",
        className,
      )}
      {...props}
    />
  );
}

function PromptInputContent({ className, ...props }: ComponentProps<"div">) {
  const context = usePromptInput();
  return (
    <div
      data-slot="prompt-input-content"
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-1",
        isRow(context) && "contents",
        className,
      )}
      {...props}
    />
  );
}

// Attachment previews above the field. Put `Attachment`s from
// `@/components/ui/attachment` inside; the compact layout expands while there
// are any.
function PromptInputAttachments({
  className,
  ...props
}: ComponentProps<"div">) {
  const { setHasAttachments } = usePromptInput();
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    setHasAttachments((ref.current?.childElementCount ?? 0) > 0);
  });
  useEffect(() => () => setHasAttachments(false), [setHasAttachments]);

  return (
    <div
      ref={ref}
      data-slot="prompt-input-attachments"
      className={cn(
        "flex flex-wrap gap-2 px-3 pt-3 pb-1 [grid-area:attachments] empty:hidden",
        className,
      )}
      {...props}
    />
  );
}

// Position, size and padding of the field (textarea or token input) for the
// current layout.
function fieldLayoutClass(context: PromptInputContextValue) {
  const { layout, size, hasAttachments } = context;
  if (isRow(context)) {
    return cn(
      "mb-0 min-h-12 self-start overflow-y-auto px-2 py-3.5 [grid-area:input] [transition:height_100ms_var(--ease-out),min-height_200ms_var(--ease-out)] motion-reduce:transition-none",
      layout === "compact" && "max-h-12 self-center overflow-y-hidden",
      hasAttachments && "pt-1",
    );
  }
  return cn(
    "px-3 pt-3",
    layout === "compact"
      ? "mb-12 min-h-18 [transition:height_100ms_var(--ease-out),min-height_200ms_var(--ease-out)]"
      : size === "sm"
        ? "mb-10 min-h-12"
        : size === "lg"
          ? "mb-14 min-h-18"
          : "mb-14 min-h-14",
    hasAttachments && "pt-1",
  );
}

function lineHeight(element: HTMLElement) {
  const style = getComputedStyle(element);
  const height = Number.parseFloat(style.lineHeight);
  if (Number.isFinite(height) && height > 0) return height;
  const fontSize = Number.parseFloat(style.fontSize);
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.2 : 20;
}

function paddingBlock(element: HTMLElement) {
  const style = getComputedStyle(element);
  return (
    (Number.parseFloat(style.paddingTop) || 0) +
    (Number.parseFloat(style.paddingBottom) || 0)
  );
}

// Content height, read with the max height lifted to 0 so a textarea reports
// its text rather than its current box.
function contentHeight(element: HTMLElement) {
  if (!(element instanceof HTMLTextAreaElement)) return element.scrollHeight;
  const maxHeight = element.style.maxHeight;
  element.style.maxHeight = "0px";
  const height = element.scrollHeight;
  element.style.maxHeight = maxHeight;
  return height;
}

// Compact and inline composers expand once the text wraps past one line, has
// a newline or attachments arrive, and collapse when it is empty again.
function syncExpanded(
  element: HTMLElement,
  text: string,
  context: PromptInputContextValue,
) {
  const { expanded, hasAttachments, setExpanded } = context;
  const hasText = text.length > 0;
  const wraps =
    element.clientWidth !== 0 &&
    Math.max(0, contentHeight(element) - paddingBlock(element)) >
      1.5 * lineHeight(element);
  if (
    !expanded &&
    (hasAttachments || (hasText && (text.includes("\n") || wraps)))
  ) {
    setExpanded(true);
    return "changed";
  }
  if (expanded && !hasText && !hasAttachments) {
    setExpanded(false);
    return "changed";
  }
  return "unchanged";
}

function PromptInputTextarea({
  className,
  disableAutosize = false,
  placeholder: placeholderProp,
  disabled,
  onKeyDown,
  onChange,
  "aria-label": ariaLabelProp,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "defaultValue"> & {
  /** Keep the field at its minimum height and scroll instead of growing. */
  disableAutosize?: boolean;
}) {
  const t = useTranslations("ui.promptInput");
  const placeholder = placeholderProp ?? t("placeholder");
  const ariaLabel = ariaLabelProp ?? t("messageInput");
  const context = usePromptInput();
  const ref = useRef<HTMLTextAreaElement>(null);
  const { value, layout, expanded, hasAttachments, maxHeight, inputRef } =
    context;
  const isDisabled =
    disabled ??
    (context.disabled || (context.lockInputOnRun && context.running));

  // Keep text typed before hydration (never sent: its Enter arrived before
  // there was anything to send it).
  useEarlyInput(ref, value, context.setValue);

  // Autosize like HeroUI: measure the text and set an explicit height, so the
  // 100ms height transition runs. A collapsed compact field stays one row.
  // Measuring collapses the field for a moment, which lays out the page
  // around it again (~2.7 ms of layout a keystroke in a long chat): text
  // only added at the end can only grow the field, so while it still fits
  // nothing is measured.
  const sized = useRef<{ text: string; key: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text or layout state changes.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || disableAutosize) return;
    if (layout !== "stacked") {
      if (syncExpanded(element, element.value, context) === "changed") return;
      if (!expanded && !hasAttachments) {
        element.style.height = `${Math.max(48, lineHeight(element) + paddingBlock(element))}px`;
        return;
      }
    }
    const text = element.value;
    const key = `${layout}|${expanded}|${hasAttachments}|${maxHeight}|${element.clientWidth}`;
    const last = sized.current;
    sized.current = { text, key };
    if (
      layout === "stacked" &&
      last?.key === key &&
      text.startsWith(last.text) &&
      element.scrollHeight <= element.clientHeight
    ) {
      return;
    }
    const height = contentHeight(element);
    element.style.height =
      typeof maxHeight === "number"
        ? `${Math.min(height, maxHeight)}px`
        : `min(${height}px, ${maxHeight})`;
  }, [value, layout, expanded, hasAttachments, maxHeight, disableAutosize]);

  return (
    <textarea
      ref={(element) => {
        ref.current = element;
        inputRef.current = element;
      }}
      data-slot="prompt-input-textarea"
      aria-label={ariaLabel}
      placeholder={placeholder}
      rows={1}
      value={value}
      disabled={isDisabled}
      onChange={(event) => {
        onChange?.(event);
        context.setValue(event.target.value);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          if (context.running && !context.allowSubmitWhileRunning) return;
          if (value.trim()) context.onSubmit?.();
        }
      }}
      className={cn(
        "block w-full resize-none bg-transparent pb-2 text-base text-field-foreground outline-none scrollbar-thin placeholder:text-field-placeholder disabled:cursor-not-allowed disabled:opacity-(--disabled-opacity) sm:text-sm",
        layout === "stacked" &&
          "[transition:height_100ms_var(--ease-out)] motion-reduce:transition-none",
        fieldLayoutClass(context),
        className,
      )}
      {...props}
    />
  );
}

/**
 * A read-only copy of the textarea's text with the same box, type, wrapping
 * and maximum height, for text a textarea cannot style (live dictation's
 * provisional words). Stack it with the textarea in one grid cell; it grows
 * with its content, so it may hold more than the textarea's value.
 */
function PromptInputTextareaMirror({
  className,
  ...props
}: ComponentProps<"div">) {
  const context = usePromptInput();
  return (
    <div
      data-slot="prompt-input-textarea-mirror"
      aria-hidden
      className={cn(
        "relative block max-h-(--prompt-input-max-height) w-full cursor-text overflow-y-auto pb-2 text-base wrap-break-word whitespace-pre-wrap text-field-foreground scrollbar-thin sm:text-sm",
        fieldLayoutClass(context),
        className,
      )}
      {...props}
    />
  );
}

function PromptInputToolbar({ className, ...props }: ComponentProps<"div">) {
  const context = usePromptInput();
  return (
    <div
      data-slot="prompt-input-toolbar"
      className={cn(
        "absolute inset-x-3 bottom-3 flex cursor-default items-center justify-between gap-2",
        isRow(context) && "contents",
        className,
      )}
      {...props}
    />
  );
}

function PromptInputToolbarStart({
  className,
  ...props
}: ComponentProps<"div">) {
  const context = usePromptInput();
  const row = isRow(context);
  return (
    <div
      data-slot="prompt-input-toolbar-start"
      className={cn(
        "flex shrink-0 cursor-default items-center gap-2",
        row && "h-8 ps-2 [grid-area:start]",
        row &&
          (context.layout === "inline" ? "mt-2 self-start" : "self-center"),
        className,
      )}
      {...props}
    />
  );
}

function PromptInputToolbarEnd({ className, ...props }: ComponentProps<"div">) {
  const context = usePromptInput();
  const row = isRow(context);
  return (
    <div
      data-slot="prompt-input-toolbar-end"
      className={cn(
        "ms-auto flex shrink-0 cursor-default items-center gap-2",
        row && "h-8 pe-2 [grid-area:end]",
        row &&
          (context.layout === "inline" ? "mt-2 self-start" : "self-center"),
        className,
      )}
      {...props}
    />
  );
}

// Toolbar buttons are 36px in the stacked layout and 32px in compact/inline.
function toolbarButtonProps(
  layout: PromptInputLayout,
  size: ComponentProps<typeof Button>["size"],
) {
  return layout === "stacked"
    ? { size: size ?? "icon", extraClass: undefined }
    : { size: size ?? "icon-sm", extraClass: "size-8" };
}

function PromptInputAction({
  tooltip,
  variant = "tertiary",
  size,
  disabled,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  /** Shown on hover and focus, with no delay. */
  tooltip?: ReactNode;
}) {
  const context = usePromptInput();
  const button = toolbarButtonProps(context.layout, size);
  const action = (
    <Button
      data-slot="prompt-input-action"
      variant={variant}
      size={button.size}
      disabled={
        context.disabled ||
        disabled ||
        (context.lockInputOnRun && context.running)
      }
      className={cn(button.extraClass, className)}
      {...props}
    />
  );
  if (tooltip === undefined) return action;
  return (
    <Tooltip>
      <TooltipTrigger delay={0} render={action} />
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

// An action that opens the file picker. Needs `onFilesAdded` on PromptInput.
function PromptInputAttach({
  children,
  onClick,
  ...props
}: ComponentProps<typeof PromptInputAction>) {
  const t = useTranslations("ui.promptInput");
  const context = usePromptInput();
  return (
    <PromptInputAction
      aria-label={t("attach")}
      onClick={(event) => {
        onClick?.(event);
        context.openFilePicker();
      }}
      {...props}
    >
      {children ?? <PaperclipIcon />}
    </PromptInputAction>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className="size-4">
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" />
    </svg>
  );
}

function PromptInputSend({
  status: statusProp,
  onStop: onStopProp,
  disabled,
  size,
  className,
  children,
  onClick,
  "aria-label": ariaLabel,
  ...props
}: ComponentProps<typeof Button> & {
  status?: PromptInputStatus;
  onStop?: () => void;
}) {
  const t = useTranslations("ui.promptInput");
  const context = usePromptInput();
  const status = statusProp ?? context.status;
  const onStop = onStopProp ?? context.onStop;
  const running = isRunning(status);
  const hasText = context.value.trim().length > 0;
  const submitWhileRunning =
    context.allowSubmitWhileRunning &&
    running &&
    (disabled === false || (disabled === undefined && hasText));
  const stoppable = running && onStop !== undefined && !submitWhileRunning;
  const isDisabled =
    disabled ??
    (context.disabled ||
      (running &&
        !stoppable &&
        !(context.allowSubmitWhileRunning && hasText)) ||
      (!running && !hasText));
  const shownStatus = submitWhileRunning ? "ready" : status;
  const button = toolbarButtonProps(context.layout, size);

  return (
    <Button
      data-slot="prompt-input-send"
      data-status={status}
      aria-label={ariaLabel ?? (stoppable ? t("stop") : t("send"))}
      variant={status === "error" ? "destructive" : "default"}
      size={button.size}
      disabled={isDisabled}
      onClick={(event) => {
        onClick?.(event);
        if (stoppable) onStop?.();
        else context.onSubmit?.();
      }}
      className={cn(button.extraClass, "[&_svg]:size-4", className)}
      {...props}
    >
      {children ??
        (shownStatus === "submitted" ? (
          <Spinner size="sm" color="current" />
        ) : shownStatus === "streaming" ? (
          <StopIcon />
        ) : shownStatus === "error" ? (
          <XIcon />
        ) : (
          <ArrowUpIcon />
        ))}
    </Button>
  );
}

function PromptInputFooter({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="prompt-input-footer"
      className={cn(
        "mt-1 text-center text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Queue                                                                      */
/* -------------------------------------------------------------------------- */

interface QueueContextValue {
  actionsVisibility: "always" | "hover";
}

const QueueContext = createContext<QueueContextValue>({
  actionsVisibility: "hover",
});

interface QueueListContextValue {
  values: readonly unknown[] | undefined;
  valuesRef: RefObject<readonly unknown[] | undefined>;
  reorder: ((values: unknown[]) => void) | undefined;
  items: Map<unknown, HTMLElement>;
}

const QueueListContext = createContext<QueueListContextValue | null>(null);

const QueueItemContext = createContext<{ value: unknown }>({
  value: undefined,
});

// Queued follow-up prompts, in a card above the shell.
function PromptInputQueue({
  actionsVisibility = "hover",
  className,
  ...props
}: ComponentProps<"div"> & {
  /** Show row actions always, or only while the row is hovered or focused. */
  actionsVisibility?: "always" | "hover";
}) {
  const { variant } = usePromptInput();
  return (
    <QueueContext value={{ actionsVisibility }}>
      <div
        data-slot="prompt-input-queue"
        data-actions-visibility={actionsVisibility}
        className={cn(
          "relative w-full shrink-0 overflow-hidden rounded-2xl border-(length:--field-border-width) border-field-border [transition:background-color_150ms_var(--ease-smooth),border-color_150ms_var(--ease-smooth)] group-focus-within/prompt-input:border-field-border-focus",
          variant === "primary"
            ? "bg-field hover:not-focus-within:border-field-border-hover"
            : "bg-fill",
          className,
        )}
        {...props}
      />
    </QueueContext>
  );
}

const REORDER_EASING = "cubic-bezier(0.25, 1, 0.5, 1)";

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Scrolls after 160px with HeroUI's fading edges. Pass `values` and
// `onReorder` to let rows be reordered; each row then needs its `value`.
function PromptInputQueueList<T>({
  values,
  onReorder,
  className,
  children,
  ...props
}: ComponentProps<"ul"> & {
  values?: readonly T[];
  onReorder?: (values: T[]) => void;
}) {
  const [items] = useState(() => new Map<unknown, HTMLElement>());
  const valuesRef = useRef<readonly unknown[] | undefined>(values);
  const tops = useRef(new Map<unknown, number>());

  // When rows change places, slide each from its old position (FLIP). A row
  // being dragged keeps following the pointer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after every reorder.
  useLayoutEffect(() => {
    valuesRef.current = values;
    const animate = !prefersReducedMotion();
    for (const [value, element] of items) {
      const top = element.offsetTop;
      const previous = tops.current.get(value);
      tops.current.set(value, top);
      const dragY = element.dataset.dragY;
      if (dragY !== undefined) {
        element.style.translate = `0 ${Number(dragY) - top}px`;
      } else if (animate && previous !== undefined && previous !== top) {
        element.animate(
          [{ translate: `0 ${previous - top}px` }, { translate: "0 0" }],
          { duration: 200, easing: REORDER_EASING },
        );
      }
    }
  }, [values]);

  return (
    <QueueListContext
      value={{
        values,
        valuesRef,
        reorder: onReorder
          ? (next: unknown[]) => onReorder(next as T[])
          : undefined,
        items,
      }}
    >
      <ScrollAreaPrimitive.Root
        data-slot="prompt-input-queue-list"
        className="relative w-full"
      >
        <ScrollAreaPrimitive.Viewport
          style={{ "--scroll-shadow-size": "40px" } as React.CSSProperties}
          className="max-h-40 w-full overflow-x-hidden rounded-[inherit] scroll-shadow-y outline-none"
        >
          <ul
            className={cn("relative m-0 list-none p-0", className)}
            {...props}
          >
            {children}
          </ul>
        </ScrollAreaPrimitive.Viewport>
        <ScrollBar orientation="vertical" />
      </ScrollAreaPrimitive.Root>
    </QueueListContext>
  );
}

function PromptInputQueueItem({
  value,
  className,
  ...props
}: Omit<ComponentProps<"li">, "value"> & {
  /** This row's entry in the list's `values`. Needed to reorder. */
  value?: unknown;
}) {
  const list = use(QueueListContext);
  return (
    <QueueItemContext value={{ value }}>
      <li
        ref={(element) => {
          if (!element || !list || value === undefined) return;
          list.items.set(value, element);
          return () => {
            list.items.delete(value);
          };
        }}
        data-slot="prompt-input-queue-item"
        className={cn(
          "group/queue-item relative flex min-w-0 items-center gap-2 px-2 py-1 not-first:border-t not-first:border-border/50 data-[dragging]:z-10 data-[dragging]:bg-field",
          className,
        )}
        {...props}
      />
    </QueueItemContext>
  );
}

function moveItem(values: readonly unknown[], from: number, to: number) {
  const next = [...values];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// The grip: drag it to move the row, or focus it and press Up/Down.
function PromptInputQueueItemHandle({
  className,
  children,
  onKeyDown,
  onPointerDown,
  "aria-label": ariaLabelProp,
  ...props
}: ComponentProps<typeof Button>) {
  const t = useTranslations("ui.promptInput");
  const ariaLabel = ariaLabelProp ?? t("reorderQueued");
  const list = use(QueueListContext);
  const { value } = use(QueueItemContext);
  const enabled =
    list?.values !== undefined &&
    list.reorder !== undefined &&
    value !== undefined;

  const move = (offset: number) => {
    const values = list?.valuesRef.current;
    if (!list?.reorder || !values) return false;
    const index = values.indexOf(value);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= values.length) return false;
    list.reorder(moveItem(values, index, target));
    return true;
  };

  return (
    <Button
      data-slot="prompt-input-queue-item-handle"
      data-reorder-enabled={enabled || undefined}
      variant="ghost"
      size="icon-xs"
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!enabled) return;
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          move(event.key === "ArrowUp" ? -1 : 1);
        }
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        const element = list?.items.get(value);
        if (!enabled || !list || !element || event.button !== 0) return;
        event.preventDefault();
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        const startY = event.clientY;
        const startTop = element.offsetTop;
        element.dataset.dragging = "";
        element.dataset.dragY = String(startTop);

        const onMove = (moveEvent: PointerEvent) => {
          const y = startTop + moveEvent.clientY - startY;
          element.dataset.dragY = String(y);
          element.style.translate = `0 ${y - element.offsetTop}px`;
          const values = list.valuesRef.current ?? [];
          const index = values.indexOf(value);
          const center = y + element.offsetHeight / 2;
          const next = list.items.get(values[index + 1]);
          const previous = list.items.get(values[index - 1]);
          if (next && center > next.offsetTop + next.offsetHeight / 2) {
            move(1);
          } else if (
            previous &&
            center < previous.offsetTop + previous.offsetHeight / 2
          ) {
            move(-1);
          }
        };
        const onEnd = () => {
          handle.removeEventListener("pointermove", onMove);
          handle.removeEventListener("pointerup", onEnd);
          handle.removeEventListener("pointercancel", onEnd);
          const from = element.style.translate || "0 0";
          delete element.dataset.dragY;
          element.style.translate = "";
          if (!prefersReducedMotion()) {
            element.animate([{ translate: from }, { translate: "0 0" }], {
              duration: 200,
              easing: REORDER_EASING,
            }).onfinish = () => {
              delete element.dataset.dragging;
            };
          } else {
            delete element.dataset.dragging;
          }
        };
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onEnd);
        handle.addEventListener("pointercancel", onEnd);
      }}
      className={cn(
        "size-7 shrink-0 text-muted-foreground data-[reorder-enabled]:cursor-grab data-[reorder-enabled]:touch-none data-[reorder-enabled]:active:cursor-grabbing",
        className,
      )}
      {...props}
    >
      {children ?? <GripVerticalIcon className="size-3.5" />}
    </Button>
  );
}

function PromptInputQueueItemBody({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-queue-item-body"
      className={cn("flex min-w-0 flex-1 items-center gap-2", className)}
      {...props}
    />
  );
}

function PromptInputQueueItemIcon({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-input-queue-item-icon"
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center self-center text-muted-foreground [&_svg:not([class*='size-'])]:size-3.5",
        className,
      )}
      {...props}
    >
      {children ?? <FileTextIcon />}
    </span>
  );
}

// The prompt text, clamped to two lines.
function PromptInputQueueItemContent({
  className,
  ...props
}: ComponentProps<"p">) {
  return (
    <p
      data-slot="prompt-input-queue-item-content"
      className={cn(
        "line-clamp-2 min-w-0 flex-1 self-center text-xs leading-tight wrap-anywhere text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function PromptInputQueueItemDescription({
  className,
  ...props
}: ComponentProps<"p">) {
  return (
    <p
      data-slot="prompt-input-queue-item-description"
      className={cn("text-xs leading-tight text-muted-foreground", className)}
      {...props}
    />
  );
}

function PromptInputQueueItemActions({
  className,
  ...props
}: ComponentProps<"div">) {
  const { actionsVisibility } = use(QueueContext);
  return (
    <div
      data-slot="prompt-input-queue-item-actions"
      className={cn(
        "flex shrink-0 items-center gap-0.5 self-center transition-opacity",
        actionsVisibility === "hover" &&
          "opacity-0 group-focus-within/queue-item:opacity-100 group-hover/queue-item:opacity-100 group-has-[[aria-expanded=true]]/queue-item:opacity-100 pointer-coarse:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

function PromptInputQueueItemAction({
  variant = "ghost",
  size = "icon-sm",
  className,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="prompt-input-queue-item-action"
      variant={variant}
      size={size}
      className={cn("[&_svg:not([class*='size-'])]:size-3.5", className)}
      {...props}
    />
  );
}

function PromptInputQueueItemRemove({
  children,
  "aria-label": ariaLabelProp,
  ...props
}: ComponentProps<typeof Button>) {
  const t = useTranslations("ui.promptInput");
  const ariaLabel = ariaLabelProp ?? t("removeQueued");
  return (
    <PromptInputQueueItemAction
      data-slot="prompt-input-queue-item-remove"
      aria-label={ariaLabel}
      {...props}
    >
      {children ?? <Trash2Icon />}
    </PromptInputQueueItemAction>
  );
}

// A "more" button. Use it as a menu trigger:
// `<DropdownMenuTrigger render={<PromptInputQueueItemMore />} />`.
function PromptInputQueueItemMore({
  children,
  "aria-label": ariaLabelProp,
  ...props
}: ComponentProps<typeof Button>) {
  const t = useTranslations("ui.promptInput");
  const ariaLabel = ariaLabelProp ?? t("moreQueueActions");
  return (
    <PromptInputQueueItemAction
      data-slot="prompt-input-queue-item-more"
      aria-label={ariaLabel}
      {...props}
    >
      {children ?? <EllipsisIcon />}
    </PromptInputQueueItemAction>
  );
}

/* -------------------------------------------------------------------------- */
/* Token input                                                                */
/* -------------------------------------------------------------------------- */

type PromptInputTokenSegment =
  | { type: "text"; text: string }
  | { type: "token"; text: string; value?: string };

type PromptInputTokenValue = readonly PromptInputTokenSegment[];

/** The prompt as plain text, tokens included. */
function tokensToString(value: PromptInputTokenValue) {
  return value.map((segment) => segment.text).join("");
}

interface TokenMatch {
  node: Text;
  start: number;
  trigger: string;
  query: string;
}

interface TokenAnchor {
  getBoundingClientRect: () => DOMRect;
  contextElement?: Element;
}

interface PromptInputTokenState {
  /** The prompt as text and token segments. */
  value: PromptInputTokenValue;
  setValue: (value: PromptInputTokenValue) => void;
  inputRef: RefObject<HTMLDivElement | null>;
  /** The caret's trigger, for anchoring the suggestion list. */
  anchor: TokenAnchor | null;
  /** Text typed after the trigger. */
  query: string;
  /** The trigger the caret sits in (`@`, `/`, …), or null. */
  trigger: string | null;
  isOpen: boolean;
  /** Replace the trigger and query with a token. */
  insertToken: (
    text: string,
    options?: { appendSpace?: boolean; value?: string },
  ) => void;
  /** Hide the list until the next edit or caret move. */
  close: () => void;
  /** Escape: keep the list closed until the caret leaves this trigger. */
  dismiss: () => void;
  /** Read the field after an edit (used by PromptInputTokenInput). */
  sync: () => void;
  listboxId: string;
}

const TOKEN_CLASS =
  "inline-flex max-w-full items-center rounded-md bg-primary-soft px-1 align-baseline text-primary select-all data-[selected]:bg-primary data-[selected]:text-primary-foreground";

function createTokenNode(text: string, value?: string) {
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.dataset.slot = "prompt-input-token";
  if (value !== undefined) span.dataset.value = value;
  span.className = TOKEN_CLASS;
  span.textContent = text;
  return span;
}

function writeTokens(element: HTMLElement, value: PromptInputTokenValue) {
  const nodes: Node[] = value.map((segment) =>
    segment.type === "token"
      ? createTokenNode(segment.text, segment.value)
      : document.createTextNode(segment.text),
  );
  // A trailing newline only shows as an empty line with a second one after it.
  if (tokensToString(value).endsWith("\n")) {
    nodes.push(document.createTextNode("\n"));
  }
  element.replaceChildren(...nodes);
}

function readTokens(element: HTMLElement): PromptInputTokenSegment[] {
  const segments: PromptInputTokenSegment[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const last = segments.at(-1);
    if (last?.type === "text") {
      segments[segments.length - 1] = { type: "text", text: last.text + text };
    } else {
      segments.push({ type: "text", text });
    }
  };
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        pushText((child.textContent ?? "").replaceAll("\u200b", ""));
      } else if (child instanceof HTMLElement) {
        if (child.dataset.slot === "prompt-input-token") {
          const value = child.dataset.value;
          segments.push(
            value === undefined
              ? { type: "token", text: child.textContent ?? "" }
              : { type: "token", text: child.textContent ?? "", value },
          );
        } else if (child.tagName === "BR") {
          if (child !== element.lastChild) pushText("\n");
        } else {
          if (segments.length > 0) pushText("\n");
          walk(child);
        }
      }
    }
  };
  walk(element);
  // Drop the extra newline that keeps an empty last line visible.
  const last = segments.at(-1);
  if (last?.type === "text" && last.text.endsWith("\n")) {
    const text = last.text.slice(0, -1);
    if (text) segments[segments.length - 1] = { type: "text", text };
    else segments.pop();
  }
  return segments;
}

function findTrigger(
  element: HTMLElement,
  triggers: readonly string[],
  allowsSpaces: boolean,
): TokenMatch | null {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) {
    return null;
  }
  const node = selection.anchorNode;
  if (
    !(node instanceof Text) ||
    !element.contains(node) ||
    node.parentElement?.closest("[data-slot=prompt-input-token]")
  ) {
    return null;
  }
  const before = node.data.slice(0, selection.anchorOffset);
  let match: TokenMatch | null = null;
  for (const trigger of triggers) {
    const start = before.lastIndexOf(trigger);
    if (start < 0 || (match && start <= match.start)) continue;
    const previous = before[start - 1];
    if (previous !== undefined && !/\s/.test(previous)) continue;
    const query = before.slice(start + trigger.length);
    if (query.includes("\n") || (!allowsSpaces && /\s/.test(query))) continue;
    match = { node, start, trigger, query };
  }
  return match;
}

function createAnchor(node: Text, start: number, length: number): TokenAnchor {
  let rect = new DOMRect();
  return {
    contextElement: node.parentElement ?? undefined,
    getBoundingClientRect: () => {
      if (node.isConnected && start + length <= node.length) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + length);
        const next = range.getBoundingClientRect();
        if (next.width > 0 || next.height > 0) rect = next;
      }
      return rect;
    },
  };
}

function markSelectedTokens(element: HTMLElement) {
  const selection = document.getSelection();
  for (const token of element.querySelectorAll<HTMLElement>(
    "[data-slot=prompt-input-token]",
  )) {
    token.toggleAttribute(
      "data-selected",
      !!selection &&
        !selection.isCollapsed &&
        selection.containsNode(token, false),
    );
  }
}

function getOptions(listboxId: string) {
  const listbox = document.getElementById(listboxId);
  return listbox
    ? Array.from(
        listbox.querySelectorAll<HTMLElement>(
          '[role="option"]:not([aria-disabled="true"])',
        ),
      )
    : [];
}

function highlightOption(
  listboxId: string,
  input: HTMLElement | null,
  index: number,
) {
  const options = getOptions(listboxId);
  let active: HTMLElement | undefined;
  options.forEach((option, i) => {
    const on = i === index;
    option.toggleAttribute("data-highlighted", on);
    option.setAttribute("aria-selected", String(on));
    if (on) active = option;
  });
  if (active) {
    active.scrollIntoView({ block: "nearest" });
    input?.setAttribute("aria-activedescendant", active.id);
  } else {
    input?.removeAttribute("aria-activedescendant");
  }
}

const DEFAULT_TRIGGERS = ["@", "/"];
const EMPTY_TOKENS: PromptInputTokenValue = [];

// Token state for PromptInputTokenInput: the value, the trigger the caret
// sits in, and how to insert a token for it.
function usePromptInputTokens({
  triggers = DEFAULT_TRIGGERS,
  allowsSpaces = false,
  defaultValue = EMPTY_TOKENS,
  value: valueProp,
  onChange,
}: {
  /** Strings that open the list at the start of a word. */
  triggers?: readonly string[];
  /** Let the query run past the first space. */
  allowsSpaces?: boolean;
  defaultValue?: PromptInputTokenValue;
  value?: PromptInputTokenValue;
  onChange?: (value: PromptInputTokenValue) => void;
} = {}): PromptInputTokenState {
  const inputRef = useRef<HTMLDivElement>(null);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [match, setMatch] = useState<TokenMatch | null>(null);
  const [anchor, setAnchor] = useState<TokenAnchor | null>(null);
  const [hidden, setHidden] = useState(false);
  const [dismissed, setDismissed] = useState<{
    node: Text;
    start: number;
  } | null>(null);
  const rendered = useRef<string | null>(null);
  const listboxId = useId();
  const value = valueProp ?? uncontrolledValue;

  const emit = (next: PromptInputTokenValue) => {
    if (valueProp === undefined) setUncontrolledValue(next);
    onChange?.(next);
  };

  const updateMatch = () => {
    const element = inputRef.current;
    if (!element) return;
    markSelectedTokens(element);
    const found = findTrigger(element, triggers, allowsSpaces);
    setHidden(false);
    setDismissed((current) =>
      current && found?.node === current.node && found.start === current.start
        ? current
        : null,
    );
    setMatch((current) => {
      if (!found) return null;
      if (
        current?.node === found.node &&
        current.start === found.start &&
        current.query === found.query
      ) {
        return current;
      }
      return found;
    });
    if (found && (match?.node !== found.node || match.start !== found.start)) {
      setAnchor(createAnchor(found.node, found.start, found.trigger.length));
    }
  };

  // Write the value into the field when it changes from outside (the initial
  // value, setValue, a controlled value). Edits made in the field are read
  // back by `sync` and not rewritten.
  useLayoutEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    const key = JSON.stringify(value);
    if (rendered.current === key) return;
    rendered.current = key;
    writeTokens(element, value);
    if (document.activeElement === element) {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  });

  useEffect(() => {
    const onSelectionChange = () => {
      if (document.activeElement === inputRef.current) updateMatch();
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () =>
      document.removeEventListener("selectionchange", onSelectionChange);
  });

  const isOpen =
    match !== null &&
    !hidden &&
    !(dismissed?.node === match.node && dismissed.start === match.start);

  return {
    value,
    setValue: (next) => {
      const element = inputRef.current;
      rendered.current = JSON.stringify(next);
      if (element) writeTokens(element, next);
      setMatch(null);
      emit(next);
    },
    inputRef,
    anchor: isOpen ? anchor : null,
    query: match?.query ?? "",
    trigger: match?.trigger ?? null,
    isOpen,
    insertToken: (text, { appendSpace = true, value: tokenValue } = {}) => {
      const element = inputRef.current;
      if (!element) return;
      const selection = document.getSelection();
      let range: Range;
      if (match?.node.isConnected) {
        range = document.createRange();
        range.setStart(match.node, match.start);
        range.setEnd(
          match.node,
          Math.min(
            match.node.length,
            match.start + match.trigger.length + match.query.length,
          ),
        );
      } else if (
        selection &&
        selection.rangeCount > 0 &&
        element.contains(selection.anchorNode)
      ) {
        range = selection.getRangeAt(0);
      } else {
        range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
      }
      range.deleteContents();
      const token = createTokenNode(text, tokenValue);
      const space = appendSpace ? document.createTextNode(" ") : null;
      const fragment = document.createDocumentFragment();
      fragment.append(token);
      if (space) fragment.append(space);
      range.insertNode(fragment);
      const caret = document.createRange();
      if (space) caret.setStart(space, 1);
      else caret.setStartAfter(token);
      caret.collapse(true);
      element.focus();
      selection?.removeAllRanges();
      selection?.addRange(caret);
      const next = readTokens(element);
      rendered.current = JSON.stringify(next);
      setMatch(null);
      emit(next);
    },
    close: () => setHidden(true),
    dismiss: () => {
      if (match) setDismissed({ node: match.node, start: match.start });
    },
    sync: () => {
      const element = inputRef.current;
      if (!element) return;
      const next = readTokens(element);
      rendered.current = JSON.stringify(next);
      emit(next);
      updateMatch();
    },
    listboxId,
  };
}

// A contenteditable field that shows tokens as pills. Use it instead of
// PromptInputTextarea; it flattens its value into the composer's text, so
// leave `value` on PromptInput unset.
function PromptInputTokenInput({
  tokens,
  placeholder: placeholderProp,
  allowsNewlines = true,
  readOnly = false,
  disabled,
  className,
  onKeyDown,
  onInput,
  onBlur,
  "aria-label": ariaLabelProp,
  ...props
}: Omit<
  ComponentProps<"div">,
  "children" | "contentEditable" | "placeholder"
> & {
  tokens: PromptInputTokenState;
  placeholder?: string;
  /** Let Shift+Enter insert a newline. */
  allowsNewlines?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("ui.promptInput");
  const placeholder = placeholderProp ?? t("placeholder");
  const ariaLabel = ariaLabelProp ?? t("messageInput");
  const context = usePromptInput();
  const text = tokensToString(tokens.value);
  const isDisabled =
    disabled ??
    (context.disabled || (context.lockInputOnRun && context.running));
  const editable = !isDisabled && !readOnly;

  // Flatten into the composer value, which drives Send and the compact layout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the text changes.
  useLayoutEffect(() => {
    if (context.value !== text) context.setValue(text);
  }, [text]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text or layout state changes.
  useLayoutEffect(() => {
    const element = tokens.inputRef.current;
    if (element && context.layout !== "stacked") {
      syncExpanded(element, text, context);
    }
  }, [text, context.layout, context.expanded, context.hasAttachments]);

  const listOpen = () =>
    tokens.isOpen && getOptions(tokens.listboxId).length > 0;

  return (
    <div
      ref={(element) => {
        tokens.inputRef.current = element;
        context.inputRef.current = element;
      }}
      role="textbox"
      tabIndex={isDisabled ? -1 : 0}
      contentEditable={editable ? "plaintext-only" : false}
      suppressContentEditableWarning
      aria-label={ariaLabel}
      aria-multiline={allowsNewlines}
      aria-autocomplete="list"
      aria-controls={tokens.isOpen ? tokens.listboxId : undefined}
      aria-disabled={isDisabled || undefined}
      aria-readonly={readOnly || undefined}
      aria-placeholder={placeholder}
      spellCheck={false}
      autoCorrect="off"
      enterKeyHint="send"
      data-slot="prompt-input-token-input"
      data-placeholder={placeholder}
      data-empty={text.length === 0 || undefined}
      onInput={(event) => {
        onInput?.(event);
        tokens.sync();
      }}
      onBlur={(event) => {
        onBlur?.(event);
        tokens.close();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (listOpen()) {
          const options = getOptions(tokens.listboxId);
          const current = options.findIndex((option) =>
            option.hasAttribute("data-highlighted"),
          );
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            const next = (current + step + options.length) % options.length;
            highlightOption(tokens.listboxId, event.currentTarget, next);
            return;
          }
          if (
            (event.key === "Enter" || event.key === "Tab") &&
            !event.shiftKey
          ) {
            event.preventDefault();
            options[Math.max(0, current)]?.click();
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            tokens.dismiss();
            return;
          }
        }
        if (event.key === "Enter") {
          if (!event.shiftKey) {
            event.preventDefault();
            if (context.running && !context.allowSubmitWhileRunning) return;
            if (text.trim()) context.onSubmit?.();
          } else if (!allowsNewlines) {
            event.preventDefault();
          }
        }
      }}
      className={cn(
        "relative w-full max-h-(--prompt-input-max-height) overflow-y-auto text-base whitespace-pre-wrap text-field-foreground outline-none wrap-anywhere scrollbar-thin sm:text-sm",
        "data-[empty]:before:pointer-events-none data-[empty]:before:absolute data-[empty]:before:text-field-placeholder data-[empty]:before:content-[attr(data-placeholder)]",
        "aria-disabled:cursor-not-allowed aria-disabled:opacity-(--disabled-opacity)",
        fieldLayoutClass(context),
        className,
      )}
      {...props}
    />
  );
}

// Keeps the highlighted option valid: the first one whenever the query
// changes, or when the highlighted one is filtered out.
function TokenSuggestionList({
  tokens,
  className,
  ...props
}: ComponentProps<"div"> & { tokens: PromptInputTokenState }) {
  const t = useTranslations("ui.promptInput");
  const resetKey = `${tokens.trigger ?? ""}${tokens.query}`;
  const lastKey = useRef<string | null>(null);

  useLayoutEffect(() => {
    const options = getOptions(tokens.listboxId);
    const current = options.findIndex((option) =>
      option.hasAttribute("data-highlighted"),
    );
    if (lastKey.current !== resetKey || current < 0) {
      lastKey.current = resetKey;
      highlightOption(tokens.listboxId, tokens.inputRef.current, 0);
    }
  });

  return (
    <div
      role="listbox"
      id={tokens.listboxId}
      aria-label={t("suggestions")}
      className={cn("flex flex-col gap-1 p-1 outline-none", className)}
      {...props}
    />
  );
}

// The suggestion list, anchored to the caret's trigger. Arrow keys move
// through it while the caret stays in the field; Enter or Tab picks.
function PromptInputTokenSuggestions({
  tokens,
  open,
  side = "bottom",
  align = "start",
  sideOffset = 8,
  className,
  ...props
}: ComponentProps<"div"> &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "align" | "sideOffset"> & {
    tokens: PromptInputTokenState;
    /** Overrides `tokens.isOpen`. */
    open?: boolean;
  }) {
  const isOpen = (open ?? tokens.isOpen) && tokens.anchor !== null;
  return (
    <PopoverPrimitive.Root
      open={isOpen}
      onOpenChange={(next, details) => {
        if (next) return;
        if (details.reason === "escape-key") tokens.dismiss();
        else tokens.close();
      }}
    >
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          anchor={tokens.anchor}
          side={side}
          align={align}
          sideOffset={sideOffset}
          className="isolate z-50"
        >
          <PopoverPrimitive.Popup
            data-slot="prompt-input-token-suggestions"
            initialFocus={false}
            finalFocus={false}
            className="max-h-(--available-height) w-max max-w-[min(22rem,80svw)] min-w-56 scroll-py-1 overflow-y-auto overscroll-contain rounded-2xl bg-overlay text-sm text-overlay-foreground shadow-overlay outline-none scrollbar-thin has-[[role=listbox]:empty]:invisible"
          >
            <TokenSuggestionList
              tokens={tokens}
              className={className}
              {...props}
            />
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

// An option in the suggestion list. Call `tokens.insertToken` in `onClick`.
function PromptInputTokenSuggestion({
  disabled = false,
  className,
  onMouseDown,
  ...props
}: ComponentProps<"div"> & { disabled?: boolean }) {
  const id = useId();
  return (
    <div
      id={id}
      role="option"
      aria-disabled={disabled || undefined}
      data-slot="prompt-input-token-suggestion"
      onMouseDown={(event) => {
        // Keep the caret in the field.
        event.preventDefault();
        onMouseDown?.(event);
      }}
      className={cn(
        "flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 text-sm outline-none select-none no-highlight [transition:box-shadow_150ms_var(--ease-out)] hover:bg-default aria-disabled:status-disabled data-[highlighted]:focus-ring motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export {
  PromptInput,
  PromptInputAction,
  PromptInputAttach,
  PromptInputAttachments,
  PromptInputContent,
  PromptInputFooter,
  PromptInputQueue,
  PromptInputQueueItem,
  PromptInputQueueItemAction,
  PromptInputQueueItemActions,
  PromptInputQueueItemBody,
  PromptInputQueueItemContent,
  PromptInputQueueItemDescription,
  PromptInputQueueItemHandle,
  PromptInputQueueItemIcon,
  PromptInputQueueItemMore,
  PromptInputQueueItemRemove,
  PromptInputQueueList,
  PromptInputSend,
  PromptInputShell,
  type PromptInputStatus,
  PromptInputTextarea,
  PromptInputTextareaMirror,
  PromptInputTokenInput,
  type PromptInputTokenSegment,
  PromptInputTokenSuggestion,
  PromptInputTokenSuggestions,
  type PromptInputTokenValue,
  PromptInputToolbar,
  PromptInputToolbarEnd,
  PromptInputToolbarStart,
  tokensToString,
  usePromptInput,
  usePromptInputTokens,
};

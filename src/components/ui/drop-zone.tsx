"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { Progress as ProgressPrimitive } from "@base-ui/react/progress";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import { CloudUpload, Trash } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Children,
  type ComponentProps,
  createContext,
  isValidElement,
  type Key,
  type ReactElement,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { ProgressIndicator, ProgressTrack } from "@/components/ui/progress";
import { DEFAULT_LOCALE, intlLocale, type Locale } from "@/i18n/config";

// HeroUI Pro Drop Zone: a dashed `border-secondary` area (16px radius, 32px
// by 24px padding, 8px gaps) with a 32px muted icon, a 14px medium label, a
// 12px muted description and an outline pill trigger 4px below. While files
// are dragged over it the area turns `primary-soft` with a primary border
// (red when the dragged types aren't accepted), both over 150ms. A visually
// hidden button inside takes keyboard focus (ring on the area), opens the
// picker on Enter/Space and accepts pasted files; clicking anywhere on the
// area opens the picker too. File items are 12px-padded, 16px-radius bordered
// rows: a 32x40 document icon with a colored format badge, a 14px name over a
// 12px meta line, a 4px progress bar (primary, green when complete, red when
// failed) and a 24px trash button. Items fade in from 8px above over 300ms,
// and on removal fade out over 200ms before the list closes the gap.

type DropZoneRejectionReason = "file-type" | "file-size" | "too-many-files";

interface DropZoneRejection {
  file: File;
  reason: DropZoneRejectionReason;
  /** A short, human-readable explanation, e.g. "Larger than 5 MB". */
  message: string;
}

interface DropZoneContextValue {
  disabled: boolean;
  accept: string | undefined;
  multiple: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  labelId: string;
  descriptionId: string;
  open: () => void;
  addFiles: (files: File[]) => void;
}

const DropZoneContext = createContext<DropZoneContextValue | null>(null);

function useDropZone() {
  const context = use(DropZoneContext);
  if (!context) {
    throw new Error("DropZone parts must be used within <DropZone>.");
  }
  return context;
}

const sizeFormats = new Map<string, Intl.NumberFormat>();

function sizeFormat(locale: Locale, minimumFractionDigits: number) {
  const key = `${locale}:${minimumFractionDigits}`;
  let format = sizeFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale), {
      minimumFractionDigits,
      maximumFractionDigits: 1,
      useGrouping: false,
    });
    sizeFormats.set(key, format);
  }
  return format;
}

// `minimumFractionDigits` 0 drops a trailing ".0" ("5 MB", not "5.0 MB").
function fileSizeText(
  bytes: number,
  locale: Locale,
  minimumFractionDigits: number,
) {
  const whole = sizeFormat(locale, 0);
  if (bytes < 1024) return `${whole.format(bytes)} B`;
  if (bytes < 1024 ** 2) return `${whole.format(Math.round(bytes / 1024))} KB`;
  const tenths = sizeFormat(locale, minimumFractionDigits);
  if (bytes < 1024 ** 3) return `${tenths.format(bytes / 1024 ** 2)} MB`;
  return `${tenths.format(bytes / 1024 ** 3)} GB`;
}

/**
 * Formats a byte count the way HeroUI's demos do: "480 KB", "2.2 MB", in
 * the page's locale (pass `useLocale()`).
 */
function formatFileSize(bytes: number, locale: Locale) {
  return fileSizeText(bytes, locale, 1);
}

type DropZoneFormatColor =
  "red" | "green" | "blue" | "orange" | "purple" | "gray";

const FORMAT_COLORS: Record<string, DropZoneFormatColor> = {
  pdf: "red",
  png: "green",
  svg: "green",
  csv: "green",
  xls: "green",
  xlsx: "green",
  jpg: "blue",
  jpeg: "blue",
  doc: "blue",
  docx: "blue",
  zip: "orange",
  json: "orange",
  mp4: "purple",
  fig: "purple",
};

/** The badge label and color for a file name: `{ format: "PDF", color: "red" }`. */
function getFileFormat(name: string) {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return {
    format: extension.toUpperCase(),
    color: FORMAT_COLORS[extension] ?? "gray",
  };
}

function acceptTokens(accept: string | undefined) {
  return (accept ?? "")
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

function matchesMime(type: string, token: string) {
  if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
  return type === token;
}

/** Whether a file matches an `accept` string ("image/*,.pdf"). */
function isAccepted(file: File, accept: string | undefined) {
  const tokens = acceptTokens(accept);
  if (tokens.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return tokens.some((token) =>
    token.startsWith(".") ? name.endsWith(token) : matchesMime(type, token),
  );
}

// While dragging, only the MIME types are known (no names or sizes), so a
// type is rejected only when it's known and no MIME token or extension could
// match it.
function mightAcceptType(type: string, accept: string | undefined) {
  const tokens = acceptTokens(accept);
  if (tokens.length === 0 || type === "") return true;
  if (tokens.some((token) => token.startsWith("."))) return true;
  return tokens.some((token) => matchesMime(type.toLowerCase(), token));
}

function hasDraggedFiles(dataTransfer: DataTransfer | null) {
  return Array.from(dataTransfer?.types ?? []).includes("Files");
}

function DropZone({
  accept,
  multiple = false,
  maxSize,
  maxFiles,
  disabled = false,
  onFiles,
  onAccept,
  onReject,
  className,
  render,
  ...props
}: Omit<useRender.ComponentProps<"div">, "onSelect"> & {
  /** Accepted file types, like the input's `accept`: "image/*,.pdf". */
  accept?: string;
  /** Allow several files per drop or pick. Without it only the first is kept. */
  multiple?: boolean;
  /** Largest accepted file, in bytes. */
  maxSize?: number;
  /**
   * Most files accepted from one drop or pick (with `multiple`). If you keep
   * a list, pass the slots it has left.
   */
  maxFiles?: number;
  disabled?: boolean;
  /** Every drop, pick or paste, split into accepted files and rejections. */
  onFiles?: (accepted: File[], rejected: DropZoneRejection[]) => void;
  /** Called with the accepted files, when there are any. */
  onAccept?: (files: File[]) => void;
  /** Called with the rejected files and why, when there are any. */
  onReject?: (rejections: DropZoneRejection[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const locale = useLocale();
  const t = useTranslations("ui.dropZone");

  function addFiles(files: File[]) {
    if (disabled || files.length === 0) return;
    const limit = multiple ? (maxFiles ?? Number.POSITIVE_INFINITY) : 1;
    const accepted: File[] = [];
    const rejected: DropZoneRejection[] = [];
    for (const file of files) {
      if (!isAccepted(file, accept)) {
        rejected.push({
          file,
          reason: "file-type",
          message: t("fileType"),
        });
      } else if (maxSize !== undefined && file.size > maxSize) {
        rejected.push({
          file,
          reason: "file-size",
          message: t("fileSize", { size: fileSizeText(maxSize, locale, 0) }),
        });
      } else if (accepted.length >= limit) {
        rejected.push({
          file,
          reason: "too-many-files",
          message: t("tooManyFiles", { limit }),
        });
      } else {
        accepted.push(file);
      }
    }
    onFiles?.(accepted, rejected);
    if (accepted.length > 0) onAccept?.(accepted);
    if (rejected.length > 0) onReject?.(rejected);
  }

  const context: DropZoneContextValue = {
    disabled,
    accept,
    multiple,
    inputRef,
    labelId: `${id}-label`,
    descriptionId: `${id}-description`,
    open: () => {
      if (!disabled) inputRef.current?.click();
    },
    addFiles,
  };

  const element = useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "flex flex-col gap-3 [--drop-zone-border-style:dashed]",
          className,
        ),
      },
      props,
    ),
    state: { slot: "drop-zone", disabled },
  });

  return <DropZoneContext value={context}>{element}</DropZoneContext>;
}

// Clicks on these (triggers, links, inputs) do their own thing instead of
// opening the picker from the area.
const AREA_CLICK_EXCLUDE =
  "button, a, input, select, textarea, label, [role=button], [role=link]";

function DropZoneArea({
  className,
  children,
  onClick,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ...props
}: ComponentProps<"div">) {
  const { disabled, accept, multiple, labelId, descriptionId, open, addFiles } =
    useDropZone();
  const t = useTranslations("ui.dropZone");
  const [drag, setDrag] = useState<"accept" | "reject" | null>(null);
  const dragDepth = useRef(0);

  function evaluate(dataTransfer: DataTransfer) {
    const items = Array.from(dataTransfer.items).filter(
      (item) => item.kind === "file",
    );
    if (!multiple && items.length > 1) return "accept";
    return items.every((item) => mightAcceptType(item.type, accept))
      ? "accept"
      : "reject";
  }

  return (
    // The click handler is a pointer convenience; the hidden button inside is
    // the keyboard and screen reader control.
    <div
      data-slot="drop-zone-area"
      data-drop-target={drag === "accept" ? "" : undefined}
      data-drag-reject={drag === "reject" ? "" : undefined}
      data-dragging={drag ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || disabled) return;
        if (
          event.target instanceof Element &&
          event.target.closest(AREA_CLICK_EXCLUDE)
        ) {
          return;
        }
        open();
      }}
      onDragEnter={(event) => {
        onDragEnter?.(event);
        if (disabled || !hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDrag(evaluate(event.dataTransfer));
      }}
      onDragOver={(event) => {
        onDragOver?.(event);
        if (disabled || !hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        onDragLeave?.(event);
        if (disabled || !hasDraggedFiles(event.dataTransfer)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDrag(null);
      }}
      onDrop={(event) => {
        onDrop?.(event);
        if (disabled || !hasDraggedFiles(event.dataTransfer)) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDrag(null);
        addFiles(Array.from(event.dataTransfer.files));
      }}
      className={cn(
        "flex cursor-(--cursor-interactive) flex-col items-center justify-center gap-2 rounded-2xl border border-border-secondary px-6 py-8 text-center outline-none [border-style:var(--drop-zone-border-style)] [forced-color-adjust:none] [transition:background-color_150ms,border-color_150ms] has-[[data-slot=drop-zone-area-button]:focus-visible]:focus-ring motion-reduce:transition-none",
        "data-drop-target:border-primary data-drop-target:bg-primary-soft",
        "data-drag-reject:border-danger data-drag-reject:bg-danger-soft",
        "data-disabled:status-disabled",
        className,
      )}
      {...props}
    >
      <button
        type="button"
        data-slot="drop-zone-area-button"
        className="sr-only"
        aria-label={t("area")}
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={open}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files);
          if (files.length === 0) return;
          event.preventDefault();
          addFiles(files);
        }}
      />
      {children}
    </div>
  );
}

function DropZoneIcon({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="drop-zone-icon"
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center text-muted-foreground [&_svg:not([class*='size-'])]:size-8",
        className,
      )}
      {...props}
    >
      {children ?? <CloudUpload />}
    </span>
  );
}

function DropZoneLabel({ className, ...props }: ComponentProps<"span">) {
  const { labelId } = useDropZone();
  return (
    <span
      id={labelId}
      data-slot="drop-zone-label"
      className={cn("text-sm font-medium text-foreground", className)}
      {...props}
    />
  );
}

function DropZoneDescription({ className, ...props }: ComponentProps<"span">) {
  const { descriptionId } = useDropZone();
  return (
    <span
      id={descriptionId}
      data-slot="drop-zone-description"
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

/**
 * Opens the file picker. An outline pill by default; pass `variant`/`size`
 * (any `Button` prop) for custom triggers.
 */
function DropZoneTrigger({
  className,
  children,
  variant = "outline",
  disabled,
  onClick,
  ...props
}: ComponentProps<typeof Button>) {
  const context = useDropZone();
  const t = useTranslations("ui.dropZone");
  return (
    <Button
      data-slot="drop-zone-trigger"
      variant={variant}
      disabled={context.disabled || disabled}
      className={cn("mt-1", className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) context.open();
      }}
      {...props}
    >
      {children ?? t("selectFiles")}
    </Button>
  );
}

/** The hidden file input the area and triggers open. */
function DropZoneInput({
  className,
  onChange,
  ...props
}: Omit<ComponentProps<"input">, "type" | "accept" | "multiple">) {
  const { inputRef, accept, multiple, disabled, addFiles } = useDropZone();
  return (
    <input
      ref={inputRef}
      type="file"
      // The trigger is the control people reach; this only opens the picker.
      tabIndex={-1}
      aria-hidden
      data-slot="drop-zone-input"
      accept={accept}
      multiple={multiple}
      disabled={disabled}
      className={cn("sr-only", className)}
      onChange={(event) => {
        onChange?.(event);
        addFiles(Array.from(event.currentTarget.files ?? []));
        // Clear it so picking the same file again still fires `change`.
        event.currentTarget.value = "";
      }}
      {...props}
    />
  );
}

/* == File list == */

interface PresenceContextValue {
  exiting: boolean;
  onExited: () => void;
}

const PresenceContext = createContext<PresenceContextValue>({
  exiting: false,
  onExited: () => {},
});

interface PresenceEntry {
  key: Key;
  element: ReactElement;
  exiting: boolean;
}

function toEntries(children: ReactNode): PresenceEntry[] {
  return Children.toArray(children)
    .filter(isValidElement)
    .map((element) => ({ key: element.key ?? "", element, exiting: false }));
}

// Keeps removed children rendered (marked as exiting) at their old position
// until their exit animation reports back.
function reconcile(previous: PresenceEntry[], current: PresenceEntry[]) {
  const currentKeys = new Set(current.map((entry) => entry.key));
  const next = [...current];
  previous.forEach((entry, index) => {
    if (currentKeys.has(entry.key)) return;
    let insertAt = 0;
    for (let i = index - 1; i >= 0; i--) {
      const anchor = previous[i]?.key;
      const found = next.findIndex((item) => item.key === anchor);
      if (found !== -1) {
        insertAt = found + 1;
        break;
      }
    }
    next.splice(insertAt, 0, { ...entry, exiting: true });
  });
  return next;
}

/**
 * Animated list of `DropZoneFileItem`s. Give each item a stable `key`: items
 * added later fade in, and removed ones fade out before the list closes up.
 */
function DropZoneFileList({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const [entries, setEntries] = useState(() => toEntries(children));
  const [previousChildren, setPreviousChildren] = useState(children);
  if (children !== previousChildren) {
    setPreviousChildren(children);
    setEntries(reconcile(entries, toEntries(children)));
  }

  // Items rendered with the list don't animate in; later ones do.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.setAttribute("data-mounted", "");
  }, []);

  return (
    <div
      ref={listRef}
      data-slot="drop-zone-file-list"
      className={cn(
        "group/file-list flex flex-col gap-2 empty:hidden",
        className,
      )}
      {...props}
    >
      {entries.map((entry) => (
        <PresenceContext
          key={entry.key}
          value={{
            exiting: entry.exiting,
            onExited: () =>
              setEntries((current) =>
                current.filter(
                  (item) => !(item.key === entry.key && item.exiting),
                ),
              ),
          }}
        >
          {entry.element}
        </PresenceContext>
      ))}
    </div>
  );
}

function DropZoneFileItem({
  className,
  status,
  ref,
  ...props
}: ComponentProps<"div"> & {
  /** Upload status: colors the progress bar and, when failed, the border. */
  status?: "uploading" | "complete" | "failed";
}) {
  const { exiting, onExited } = use(PresenceContext);
  const itemRef = useRef<HTMLDivElement>(null);
  const finishExit = useEffectEvent(onExited);

  // Exit: fade out over 200ms, then collapse the row (and the gap after it)
  // so the items below slide up, like HeroUI's layout animation.
  useEffect(() => {
    const element = itemRef.current;
    if (!exiting || !element) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finishExit();
      return;
    }
    let cancelled = false;
    let collapse: Animation | undefined;
    let listCollapse: Animation | undefined;
    const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      easing: "ease-out",
      fill: "forwards",
    });
    fade.finished
      .then(() => {
        if (cancelled) return;
        element.style.overflow = "hidden";
        const style = getComputedStyle(element);
        const borders =
          Number.parseFloat(style.borderTopWidth) +
          Number.parseFloat(style.borderBottomWidth);
        const timing: KeyframeAnimationOptions = {
          duration: 250,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        };
        // The gap next to this item goes with it. The last item takes the
        // gap around the list instead (the empty list hides), by pulling the
        // list's own margin, since a list can't shrink below zero height.
        const list = element.parentElement;
        let gap = 0;
        if (list && list.childElementCount > 1) {
          gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
        } else if (list?.parentElement) {
          const outerGap =
            Number.parseFloat(getComputedStyle(list.parentElement).rowGap) || 0;
          listCollapse = list.animate(
            [{ marginBottom: "0px" }, { marginBottom: `${-outerGap}px` }],
            timing,
          );
        }
        collapse = element.animate(
          [
            {
              height: `${element.offsetHeight}px`,
              paddingTop: style.paddingTop,
              paddingBottom: style.paddingBottom,
              marginBottom: "0px",
            },
            {
              height: "0px",
              paddingTop: "0px",
              paddingBottom: "0px",
              // Borders can't shrink below 1px, so the margin absorbs them.
              marginBottom: `${-(gap + borders)}px`,
            },
          ],
          timing,
        );
        return collapse.finished;
      })
      .then(() => {
        if (!cancelled) finishExit();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      fade.cancel();
      collapse?.cancel();
      listCollapse?.cancel();
      element.style.overflow = "";
    };
  }, [exiting]);

  return (
    <div
      ref={(node) => {
        itemRef.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
      }}
      data-slot="drop-zone-file-item"
      data-status={status}
      data-exiting={exiting ? "" : undefined}
      inert={exiting}
      className={cn(
        "group/file-item relative flex items-start gap-3 rounded-2xl border border-border p-3 [transition:opacity_300ms_ease-out,translate_300ms_ease-out,border-color_150ms] data-[status=failed]:border-danger/30 motion-reduce:transition-none",
        "group-data-mounted/file-list:starting:-translate-y-2 group-data-mounted/file-list:starting:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

const formatBadgeColors: Record<DropZoneFormatColor, string> = {
  red: "bg-red-500",
  green: "bg-green-500",
  blue: "bg-blue-500",
  orange: "bg-orange-500",
  purple: "bg-purple-500",
  gray: "bg-gray-500",
};

/** A 32x40 document icon with a colored format badge ("PDF"). */
function DropZoneFileFormatIcon({
  className,
  format,
  color = "gray",
  ...props
}: ComponentProps<"span"> & {
  /** Badge label, e.g. "PDF". Leave empty for a plain document. */
  format?: string;
  color?: DropZoneFormatColor;
}) {
  return (
    <span
      data-slot="drop-zone-file-format-icon"
      aria-hidden="true"
      className={cn("relative h-10 w-8 shrink-0", className)}
      {...props}
    >
      <svg viewBox="0 0 32 40" fill="none" className="size-full">
        <path
          d="M8 .75h9.51a5.25 5.25 0 0 1 3.72 1.54l8.48 8.48a5.25 5.25 0 0 1 1.54 3.72V34a5.25 5.25 0 0 1-5.25 5.25H8A5.25 5.25 0 0 1 2.75 34V6A5.25 5.25 0 0 1 8 .75Z"
          className="fill-surface stroke-border"
          strokeWidth="1.5"
        />
        <path
          d="M19 1v7a4 4 0 0 0 4 4h8"
          className="stroke-border"
          strokeWidth="1.5"
        />
      </svg>
      {format ? (
        <span
          data-slot="drop-zone-file-format-icon-badge"
          data-color={color}
          className={cn(
            "absolute bottom-1 left-0 flex h-3.5 max-w-8 items-center overflow-hidden rounded-sm px-[3px] py-0.5 text-[8px] leading-none font-bold whitespace-nowrap text-white uppercase",
            formatBadgeColors[color],
          )}
        >
          {format}
        </span>
      ) : null}
    </span>
  );
}

/**
 * A 40px image thumbnail in place of the format icon. Pass the `File` and it
 * makes (and later revokes) an object URL for it, or pass `src`.
 */
function DropZoneFilePreview({
  className,
  file,
  src,
  alt = "",
  ...props
}: ComponentProps<"span"> & { file?: File; src?: string; alt?: string }) {
  const [objectUrl, setObjectUrl] = useState<string>();
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
      setObjectUrl(undefined);
    };
  }, [file]);
  const source = src ?? objectUrl;

  return (
    <span
      data-slot="drop-zone-file-preview"
      className={cn(
        "relative size-10 shrink-0 overflow-hidden rounded-lg bg-default after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:outline after:-outline-offset-1 after:outline-black/10 dark:after:outline-white/10",
        className,
      )}
      {...props}
    >
      {source ? (
        <img src={source} alt={alt} className="size-full object-cover" />
      ) : null}
    </span>
  );
}

function DropZoneFileInfo({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="drop-zone-file-info"
      className={cn("flex min-w-0 flex-1 flex-col gap-0.5", className)}
      {...props}
    />
  );
}

function DropZoneFileName({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="drop-zone-file-name"
      className={cn("truncate text-sm font-medium text-foreground", className)}
      {...props}
    />
  );
}

function DropZoneFileMeta({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="drop-zone-file-meta"
      className={cn(
        "flex items-center gap-1 text-xs text-muted-foreground tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The upload's 4px progress bar. Renders its own track and fill unless you
 * compose `DropZoneFileProgressTrack` and `DropZoneFileProgressFill`.
 */
function DropZoneFileProgress({
  className,
  children,
  ...props
}: ProgressPrimitive.Root.Props) {
  const t = useTranslations("ui.dropZone");
  return (
    <ProgressPrimitive.Root
      data-slot="drop-zone-file-progress"
      aria-label={t("uploadProgress")}
      className={cn(
        "mt-1 w-full pt-1 [--progress-fill:var(--primary)] [--progress-height:--spacing(1)] [--progress-radius:var(--radius-xs)] group-data-[status=complete]/file-item:[--progress-fill:var(--success)] group-data-[status=failed]/file-item:[--progress-fill:var(--danger)]",
        className,
      )}
      {...props}
    >
      {children ?? (
        <DropZoneFileProgressTrack>
          <DropZoneFileProgressFill />
        </DropZoneFileProgressTrack>
      )}
    </ProgressPrimitive.Root>
  );
}

function DropZoneFileProgressTrack(
  props: ComponentProps<typeof ProgressTrack>,
) {
  return <ProgressTrack data-slot="drop-zone-file-progress-track" {...props} />;
}

function DropZoneFileProgressFill(
  props: ComponentProps<typeof ProgressIndicator>,
) {
  return (
    <ProgressIndicator data-slot="drop-zone-file-progress-fill" {...props} />
  );
}

/** A small red text button for retrying a failed upload. */
function DropZoneFileRetryTrigger({
  className,
  children,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  const t = useTranslations("ui.dropZone");
  return (
    <button
      type={type}
      data-slot="drop-zone-file-retry-trigger"
      className={cn(
        "mt-0.5 w-fit cursor-(--cursor-interactive) rounded-xs p-0 text-xs font-medium text-danger no-highlight outline-none hover:underline focus-visible:focus-ring disabled:status-disabled",
        className,
      )}
      {...props}
    >
      {children ?? t("retry")}
    </button>
  );
}

function DropZoneFileRemoveTrigger({
  className,
  children,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  const t = useTranslations("ui.dropZone");
  return (
    <button
      type={type}
      data-slot="drop-zone-file-remove-trigger"
      aria-label={t("removeFile")}
      className={cn(
        "flex shrink-0 cursor-(--cursor-interactive) items-center justify-center rounded-md p-1 text-muted-foreground no-highlight outline-none [transition:color_150ms] hover:text-foreground focus-visible:focus-ring active:text-foreground disabled:status-disabled motion-reduce:transition-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children ?? <Trash />}
    </button>
  );
}

export {
  DropZone,
  DropZoneArea,
  DropZoneDescription,
  DropZoneFileFormatIcon,
  DropZoneFileInfo,
  DropZoneFileItem,
  DropZoneFileList,
  DropZoneFileMeta,
  DropZoneFileName,
  DropZoneFilePreview,
  DropZoneFileProgress,
  DropZoneFileProgressFill,
  DropZoneFileProgressTrack,
  DropZoneFileRemoveTrigger,
  DropZoneFileRetryTrigger,
  type DropZoneFormatColor,
  DropZoneIcon,
  DropZoneInput,
  DropZoneLabel,
  type DropZoneRejection,
  type DropZoneRejectionReason,
  DropZoneTrigger,
  formatFileSize,
  getFileFormat,
  useDropZone,
};

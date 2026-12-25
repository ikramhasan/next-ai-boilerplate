"use client";

import { cn } from "cn";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileCodeIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  ImageIcon,
  ImageOffIcon,
  type LucideIcon,
  PresentationIcon,
  TimerOffIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ComponentProps,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, intlLocale, type Locale } from "@/i18n/config";

// Message attachments: how files appear inside a sent message (the composer
// cards are `attachment.tsx`).
//
// Images (MessageAttachmentGallery): one image keeps its own shape (clamped
// between 3:4 and 16:9, up to 320px wide); two sit side by side, three in a
// row, four in a 2×2 grid, and more show the first four with "+N" over the
// last. Every tile reserves its aspect ratio before the image arrives, so
// nothing moves when it loads. Tiles have a 16px radius (12px in a grid), a
// 1px black/white 10% inner outline, a skeleton shimmer while loading, and a
// quiet placeholder when an image failed or expired. Pressing a tile opens a
// dialog preview with the image contained on a dark stage, previous / next
// buttons, a "2 of 5" counter, ArrowLeft / ArrowRight (Home / End), and a
// horizontal swipe that tracks the finger and flings to the next image.
//
// Files (MessageAttachmentFile): a 40px pill-cornered chip like a composer
// card but borderless on `default`: a 28px tinted type tile (PDF danger,
// sheets success, slides warning, Word and code primary…; `fileKindOf`, which
// the composer cards share), the name truncated in the middle so the
// extension stays visible, and "PDF · 2.4 MB" under it. Loading shimmers the
// name; failed and expired swap the detail line. With `href` the chip is a
// link.
//
//   <MessageAttachments>
//     <MessageAttachmentGallery images={images} />
//     <MessageAttachmentFile name="Q3 report.pdf" size={2400000} />
//   </MessageAttachments>

type MessageAttachmentStatus = "ready" | "loading" | "error" | "expired";

interface MessageAttachmentImageData {
  src: string;
  alt: string;
  /** Intrinsic size, to reserve the right shape before the image loads. */
  width?: number;
  height?: number;
  /** `loading` keeps the skeleton (still uploading); `expired` and `error` show a placeholder. */
  status?: MessageAttachmentStatus;
  /** A larger version for the preview. Defaults to `src`. */
  previewSrc?: string;
}

const MAX_TILES = 4;

/** 0 → "0 B", 2400000 → "2.4 MB". Decimal units, like Finder and most upload UIs. */
const sizeFormats = new Map<string, Intl.NumberFormat>();

// `digits` fraction digits, always shown ("1.0"), in the locale's digits.
function sizeFormat(locale: Locale, digits: number) {
  const key = `${locale}:${digits}`;
  let format = sizeFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(intlLocale(locale), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false,
    });
    sizeFormats.set(key, format);
  }
  return format;
}

// Units stay Latin ("KB") in every language; the digits follow the locale.
function formatFileSize(bytes: number, locale: Locale) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return `${sizeFormat(locale, 0).format(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  // Rounded by `toFixed`, as before, then written in the locale's digits.
  const digits = value < 10 ? 1 : 0;
  const rounded = Number(value.toFixed(digits));
  return `${sizeFormat(locale, digits).format(rounded)} ${units[unit]}`;
}

function MessageAttachments({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="message-attachments"
      className={cn(
        "flex w-full min-w-0 flex-col gap-2 group-data-[align=end]/message:items-end",
        className,
      )}
      {...props}
    />
  );
}

const tileClassName =
  "relative block size-full min-w-0 overflow-hidden bg-surface-secondary after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:outline after:-outline-offset-1 after:outline-black/10 dark:after:outline-white/10";

/** Every word on the tile is in its name: speech input finds it by them. */
function imageLabel(
  t: ReturnType<typeof useTranslations<"ui.messageAttachment">>,
  image: MessageAttachmentImageData,
  more: number,
) {
  if (more > 0) {
    return t("openWithMore", { name: image.alt, count: more });
  }
  if (image.status === "error") {
    return t("imageErrorNamed", { name: image.alt });
  }
  return image.status === "expired"
    ? t("expiredNamed", { name: image.alt })
    : t("open", { name: image.alt });
}

// The image inside a tile (or the preview): fades in over 200ms once loaded,
// with the skeleton under it until then.
function GalleryImage({
  image,
  sizes,
  fit = "cover",
  className,
}: {
  image: MessageAttachmentImageData;
  sizes?: string;
  fit?: "cover" | "contain";
  className?: string;
}) {
  const status = image.status ?? "ready";
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const src = fit === "contain" ? (image.previewSrc ?? image.src) : image.src;
  const isLoaded = loaded === src;
  const isFailed = failed === src || status === "error";
  const t = useTranslations("ui.messageAttachment");

  if (status === "expired" || isFailed) {
    const expired = status === "expired";
    const Icon = expired ? TimerOffIcon : ImageOffIcon;
    return (
      <span
        data-slot="message-attachment-image-placeholder"
        data-status={expired ? "expired" : "error"}
        className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground"
      >
        <Icon aria-hidden="true" className="size-5" />
        <span className="line-clamp-2">
          {expired ? t("expired") : t("imageError")}
        </span>
      </span>
    );
  }

  return (
    <>
      {isLoaded ? null : (
        <Skeleton
          aria-hidden="true"
          className="absolute inset-0 rounded-none"
        />
      )}
      {status === "loading" ? null : (
        // biome-ignore lint/performance/noImgElement: user content of unknown origin and size; next/image needs configured hosts
        <img
          // A cached image can finish before hydration, so check on mount too.
          ref={(node) => {
            if (node?.complete && node.naturalWidth > 0) setLoaded(src);
          }}
          src={src}
          alt={image.alt}
          sizes={sizes}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
          data-loaded={isLoaded || undefined}
          className={cn(
            "absolute inset-0 size-full opacity-0 transition-opacity duration-200 ease-out data-loaded:opacity-100 motion-reduce:transition-none",
            fit === "cover" ? "object-cover" : "object-contain",
            className,
          )}
        />
      )}
    </>
  );
}

function aspectOf(image: MessageAttachmentImageData) {
  if (!image.width || !image.height) return 4 / 3;
  return Math.min(Math.max(image.width / image.height, 3 / 4), 16 / 9);
}

function MessageAttachmentGallery({
  images,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  images: MessageAttachmentImageData[];
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const t = useTranslations("ui.messageAttachment");
  const count = images.length;
  if (count === 0) return null;

  const visible = images.slice(0, MAX_TILES);
  const hidden = count - visible.length;
  const single = count === 1;
  const columns = count === 2 || count >= 4 ? 2 : count === 3 ? 3 : 1;

  return (
    <>
      <div
        data-slot="message-attachment-gallery"
        data-count={Math.min(count, MAX_TILES + 1)}
        className={cn(
          "grid w-full gap-1",
          single ? "max-w-80" : columns === 3 ? "max-w-96" : "max-w-72",
          className,
        )}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        {...props}
      >
        {visible.map((image, index) => {
          const isLast = index === visible.length - 1 && hidden > 0;
          const status = image.status ?? "ready";
          const openable = status !== "loading";
          return (
            <button
              // Attachments are a fixed list for a sent message.
              // biome-ignore lint/suspicious/noArrayIndexKey: the list never reorders
              key={index}
              type="button"
              data-slot="message-attachment-image"
              data-status={status}
              data-more={isLast ? "" : undefined}
              disabled={!openable}
              aria-label={imageLabel(t, image, isLast ? hidden : 0)}
              onClick={() => setOpenIndex(index)}
              className={cn(
                tileClassName,
                "cursor-zoom-in no-highlight outline-none [transition:scale_150ms_var(--ease-out)] focus-visible:focus-ring active:scale-[0.98] disabled:cursor-default motion-reduce:transition-none",
                single ? "rounded-2xl" : "aspect-square rounded-xl",
              )}
              style={single ? { aspectRatio: aspectOf(image) } : undefined}
            >
              <GalleryImage image={image} sizes={single ? "320px" : "160px"} />
              {isLast ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-center bg-black/50 text-lg font-medium text-white tabular-nums"
                >
                  {t("moreCount", { count: hidden })}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <MessageAttachmentPreview
        images={images}
        index={openIndex}
        onIndexChange={setOpenIndex}
      />
    </>
  );
}

const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 0.11;

// The dialog preview. `index` null is closed.
function MessageAttachmentPreview({
  images,
  index,
  onIndexChange,
}: {
  images: MessageAttachmentImageData[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
}) {
  // Keep the last image while the dialog animates out.
  const [shownIndex, setShownIndex] = useState(index ?? 0);
  if (index !== null && index !== shownIndex) setShownIndex(index);

  const stageRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("ui.messageAttachment");
  const drag = useRef<{ x: number; t: number; id: number } | null>(null);

  const count = images.length;
  const current = Math.min(shownIndex, count - 1);
  const image = images[current];
  const go = (next: number) => {
    if (next >= 0 && next < count) onIndexChange(next);
  };

  const setOffset = (dx: number, animate: boolean) => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.transition = animate
      ? "translate 200ms var(--ease-out-quint)"
      : "none";
    stage.style.translate = dx === 0 ? "" : `${dx}px 0`;
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.pointerType === "mouse" || drag.current) return;
    drag.current = {
      x: event.clientX,
      t: event.timeStamp,
      id: event.pointerId,
    };
    // Keeps the drag when the finger leaves the stage; optional.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    let dx = event.clientX - start.x;
    // Friction past the ends.
    if ((dx > 0 && current === 0) || (dx < 0 && current === count - 1)) {
      dx *= 0.25;
    }
    setOffset(dx, false);
  };
  const onPointerEnd = (event: ReactPointerEvent) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    const dx = event.clientX - start.x;
    const velocity = Math.abs(dx) / Math.max(event.timeStamp - start.t, 1);
    const next = dx < 0 ? current + 1 : current - 1;
    setOffset(0, true);
    if (
      (Math.abs(dx) > SWIPE_DISTANCE || velocity > SWIPE_VELOCITY) &&
      Math.abs(dx) > 10
    ) {
      go(next);
    }
  };

  if (!image) return null;

  return (
    <Dialog
      open={index !== null}
      onOpenChange={(open) => {
        if (!open) onIndexChange(null);
      }}
    >
      <DialogContent
        size="cover"
        backdrop="blur"
        data-slot="message-attachment-preview"
        className="gap-0 overflow-hidden p-0"
        onKeyDown={(event) => {
          const keys: Record<string, number> = {
            ArrowLeft: current - 1,
            ArrowRight: current + 1,
            Home: 0,
            End: count - 1,
          };
          const target = keys[event.key];
          if (target === undefined) return;
          event.preventDefault();
          go(target);
        }}
      >
        <div className="flex items-center gap-3 border-b border-separator py-3 ps-5 pe-14">
          <DialogTitle className="min-w-0 truncate text-sm">
            {image.alt}
          </DialogTitle>
          {count > 1 ? (
            <DialogDescription className="ms-auto shrink-0 text-xs tabular-nums">
              {t("position", { current: current + 1, count })}
            </DialogDescription>
          ) : null}
        </div>
        <div
          className="relative min-h-0 flex-1 touch-pan-y overflow-hidden bg-surface-secondary select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <div ref={stageRef} className="absolute inset-4 sm:inset-6">
            <GalleryImage
              key={current}
              image={image}
              fit="contain"
              sizes="100vw"
            />
          </div>
          {count > 1 ? (
            <>
              <PreviewNavButton
                side="start"
                disabled={current === 0}
                onClick={() => go(current - 1)}
              />
              <PreviewNavButton
                side="end"
                disabled={current === count - 1}
                onClick={() => go(current + 1)}
              />
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreviewNavButton({
  side,
  ...props
}: ComponentProps<typeof Button> & { side: "start" | "end" }) {
  const Icon = side === "start" ? ChevronLeftIcon : ChevronRightIcon;
  const t = useTranslations("ui.messageAttachment");
  return (
    <Button
      variant="tertiary"
      size="icon"
      aria-label={side === "start" ? t("previousImage") : t("nextImage")}
      focusableWhenDisabled
      className={cn(
        "absolute top-1/2 -translate-y-1/2 shadow-overlay rtl:[&_svg]:-scale-x-100",
        side === "start" ? "start-3" : "end-3",
      )}
      {...props}
    >
      <Icon />
    </Button>
  );
}

type FileKindTone = "default" | "primary" | "success" | "warning" | "danger";

/** The kinds whose label is a word, not a format's name ("PDF", "Word"). */
type FileKindLabelKey =
  | "image"
  | "presentation"
  | "spreadsheet"
  | "archive"
  | "code"
  | "audio"
  | "video"
  | "text"
  | "document"
  | "file";

interface FileKind {
  /** The English label; show `useFileKindLabel()(kind)` to users. */
  label: string;
  /** Translates `label` (`ui.messageAttachment.kinds.*`) when it is a word. */
  labelKey?: FileKindLabelKey;
  icon: LucideIcon;
  /** The tile's tint, as `AttachmentMedia`'s `tone`. */
  tone: FileKindTone;
}

// Matched in order against "<media type> <extension>", so the specific rules
// come first: every Office media type contains "officedocument" and "xml"
// (the code rule), and the generic document rule matches "document".
const fileKinds: Array<[RegExp, FileKind]> = [
  [
    /^image\//,
    { label: "Image", labelKey: "image", icon: ImageIcon, tone: "primary" },
  ],
  [/pdf/, { label: "PDF", icon: FileTextIcon, tone: "danger" }],
  [
    /wordprocessingml|msword|\bdocx?\b/,
    { label: "Word", icon: FileTextIcon, tone: "primary" },
  ],
  [
    /presentationml|powerpoint|\bpptx?\b/,
    { label: "PowerPoint", icon: PresentationIcon, tone: "warning" },
  ],
  [
    /spreadsheetml|ms-excel|\bxlsx?\b/,
    { label: "Excel", icon: FileSpreadsheetIcon, tone: "success" },
  ],
  [/csv/, { label: "CSV", icon: FileSpreadsheetIcon, tone: "success" }],
  [
    /tab-separated|\btsv\b/,
    { label: "TSV", icon: FileSpreadsheetIcon, tone: "success" },
  ],
  [
    /presentation|\bodp\b/,
    {
      label: "Presentation",
      labelKey: "presentation",
      icon: PresentationIcon,
      tone: "warning",
    },
  ],
  [
    /sheet|excel|\bods\b/,
    {
      label: "Spreadsheet",
      labelKey: "spreadsheet",
      icon: FileSpreadsheetIcon,
      tone: "success",
    },
  ],
  [
    /zip|tar|gzip|rar|7z|compressed/,
    {
      label: "Archive",
      labelKey: "archive",
      icon: FileArchiveIcon,
      tone: "warning",
    },
  ],
  [/\bjson\b/, { label: "JSON", icon: FileCodeIcon, tone: "primary" }],
  [/\bhtml?\b/, { label: "HTML", icon: FileCodeIcon, tone: "primary" }],
  [/\bxml\b/, { label: "XML", icon: FileCodeIcon, tone: "primary" }],
  [/\bya?ml\b/, { label: "YAML", icon: FileCodeIcon, tone: "primary" }],
  [
    /json|javascript|typescript|x-python|html|xml|yaml|x-sh|css/,
    { label: "Code", labelKey: "code", icon: FileCodeIcon, tone: "primary" },
  ],
  [
    /audio|\b(mp3|m4[ab]|wav|aac|flac|og[ga]|opus|aiff?|amr)\b/,
    { label: "Audio", labelKey: "audio", icon: FileAudioIcon, tone: "primary" },
  ],
  [
    /video|\b(mp4|m4v|mov|qt|webm)\b/,
    { label: "Video", labelKey: "video", icon: FileVideoIcon, tone: "primary" },
  ],
  [
    /markdown|\bmd\b/,
    { label: "Markdown", icon: FileTextIcon, tone: "primary" },
  ],
  [
    /text\/plain|\btxt\b/,
    { label: "Text", labelKey: "text", icon: FileTextIcon, tone: "primary" },
  ],
  [
    /word|document|text|rtf/,
    {
      label: "Document",
      labelKey: "document",
      icon: FileTextIcon,
      tone: "primary",
    },
  ],
];

/**
 * The icon, tint and short label for a file: by media type and extension,
 * so a file the browser typed wrongly (or not at all) still lands right.
 */
function fileKindOf(type: string | undefined, name: string): FileKind {
  const extension = name.includes(".")
    ? name.slice(name.lastIndexOf(".") + 1).toLowerCase()
    : "";
  const haystack = `${type ?? ""} ${extension}`.toLowerCase();
  const match = fileKinds.find(([pattern]) => pattern.test(haystack));
  if (match) return match[1];
  return {
    ...(extension
      ? { label: extension.toUpperCase() }
      : { label: "File", labelKey: "file" as const }),
    icon: FileIcon,
    tone: "default",
  };
}

// The chip is `default`, so the neutral tile sits on `surface`.
const chipTileTones: Record<FileKindTone, string> = {
  default: "bg-surface text-muted-foreground",
  primary: "bg-primary-soft text-primary-soft-foreground",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  danger: "bg-danger-soft text-danger-soft-foreground",
};

// "Quarterly report final.pdf" → ["Quarterly report final", ".pdf"], so the
// extension stays visible when the name truncates.
/** A file kind's label in the page's language. */
function useFileKindLabel() {
  const t = useTranslations("ui.messageAttachment.kinds");
  return (kind: FileKind) => (kind.labelKey ? t(kind.labelKey) : kind.label);
}

function splitName(name: string) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || name.length - dot > 9) return [name, ""] as const;
  return [name.slice(0, dot), name.slice(dot)] as const;
}

function MessageAttachmentFile({
  name,
  type,
  size,
  typeLabel,
  status = "ready",
  href,
  trailing,
  className,
  ...props
}: Omit<ComponentProps<"a">, "children"> & {
  name: string;
  /** MIME type. Picks the icon and the type label. */
  type?: string;
  /** Size in bytes. */
  size?: number;
  /** Overrides the type label ("PDF"). */
  typeLabel?: string;
  status?: MessageAttachmentStatus;
  /** Opens the file. Without it the chip is not interactive. */
  href?: string;
  /** After the name, such as a download icon. */
  trailing?: ReactNode;
}) {
  const t = useTranslations("ui.messageAttachment");
  const locale = useLocale();
  const kindLabel = useFileKindLabel();
  const kind = fileKindOf(type, name);
  const Icon =
    status === "expired"
      ? TimerOffIcon
      : status === "error"
        ? ImageOffIcon
        : kind.icon;
  const [base, extension] = splitName(name);
  const interactive = href !== undefined && status === "ready";
  const detail =
    status === "expired"
      ? t("expired")
      : status === "error"
        ? t("fileError")
        : [
            typeLabel ?? kindLabel(kind),
            size === undefined ? null : formatFileSize(size, locale),
          ]
            .filter(Boolean)
            .join(" · ");

  const content = (
    <>
      <span
        data-slot="message-attachment-file-icon"
        aria-hidden="true"
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-[10px] [&>svg]:size-4",
          status === "ready" || status === "loading"
            ? chipTileTones[kind.tone]
            : chipTileTones.default,
        )}
      >
        <Icon />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          data-slot="message-attachment-file-name"
          title={name}
          className={cn(
            "flex min-w-0 text-[0.8125rem] leading-[1.0625rem] font-medium text-foreground",
            status === "loading" && "heroui-shimmer",
            (status === "expired" || status === "error") &&
              "text-muted-foreground",
          )}
        >
          <span className="min-w-0 truncate">{base}</span>
          <span className="shrink-0">{extension}</span>
        </span>
        <span
          data-slot="message-attachment-file-detail"
          className={cn(
            "truncate text-[0.6875rem] leading-[0.9375rem] text-muted-foreground tabular-nums",
            status === "error" && "text-danger-soft-foreground",
          )}
        >
          {status === "loading" ? t("uploading") : detail}
        </span>
      </span>
      {trailing}
    </>
  );

  const chipClassName = cn(
    "flex h-12 w-fit max-w-full min-w-44 items-center gap-2.5 rounded-2xl bg-default py-2 ps-2 pe-3.5 text-start sm:max-w-72",
    interactive &&
      "cursor-pointer no-highlight outline-none [transition:background-color_150ms_var(--ease-smooth),scale_150ms_var(--ease-out)] hover:bg-default-hover focus-visible:focus-ring active:scale-[0.98] motion-reduce:transition-none",
    className,
  );

  if (interactive) {
    return (
      <a
        data-slot="message-attachment-file"
        data-status={status}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={chipClassName}
        {...props}
      >
        {content}
      </a>
    );
  }

  return (
    <div
      data-slot="message-attachment-file"
      data-status={status}
      aria-busy={status === "loading" || undefined}
      className={chipClassName}
    >
      {content}
    </div>
  );
}

// A wrapping row of file chips.
function MessageAttachmentFiles({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="message-attachment-files"
      className={cn(
        "flex max-w-full min-w-0 flex-wrap gap-2 group-data-[align=end]/message:justify-end",
        className,
      )}
      {...props}
    />
  );
}

export {
  type FileKind,
  fileKindOf,
  formatFileSize,
  MessageAttachmentFile,
  MessageAttachmentFiles,
  MessageAttachmentGallery,
  type MessageAttachmentImageData,
  MessageAttachmentPreview,
  type MessageAttachmentStatus,
  MessageAttachments,
  useFileKindLabel,
};

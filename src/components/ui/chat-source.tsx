"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import { FileTextIcon } from "lucide-react";
import {
  Children,
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useState,
} from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";

// HeroUI Pro Chat Source: citation chips and grouped source lists.
// - Chip: 24px tall pill, 1px border on a `default` fill (hover
//   `default-hover`, 150ms), 4px start / 8px end padding, 4px gap, 12px text
//   in the foreground at 86%. A 16px favicon, custom logo, or first-letter
//   badge (10px medium uppercase on `surface`) leads; documents get a muted
//   file icon and no link.
// - Preview: our hover card (16px radius, 16px padding, overlay shadow,
//   `motion-hover-card`: 0.97 zoom, 150ms in / 100ms out) 320px wide, 8px
//   above the chip, opening after 150ms. A logo + domain row (14px), a 14px
//   medium title and a 14px muted description, each clamped to two lines.
// - Group: a 12px medium muted trigger (32px min height) with a 14px chevron
//   that turns -180deg in 150ms; the panel eases height and opacity over 150ms
//   and gains a 1px separator on top while open, then 8px padding plus 8px
//   above the wrapping chip list (8px gap).
// - "+N more": a 24px outlined pill in 12px muted text; it shows the rest in
//   place (no animation) and becomes "Show less".

type ChatSourceType = "url" | "document";

interface ChatSourceContextValue {
  href?: string;
  title?: string;
  description?: string;
  faviconUrl?: string;
  icon?: ReactNode;
  sourceType: ChatSourceType;
  hasPreview: boolean;
}

const ChatSourceContext = createContext<ChatSourceContextValue>({
  sourceType: "document",
  hasPreview: false,
});

function domainOf(href: string | undefined) {
  if (!href) return undefined;
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

// A cited link or file. With `href` the chip links to it (new tab) and shows
// a hover preview when there is a title or description; without, it's a
// document chip. Renders only inline elements, so it can sit in a paragraph.
function ChatSource({
  href,
  title,
  description,
  faviconUrl,
  icon,
  sourceType,
  enablePreview,
  className,
  children,
  ...props
}: Omit<ComponentProps<"span">, "title"> & {
  /** URL the chip links to. */
  href?: string;
  /** Label of the chip. Defaults to the domain of `href`. */
  title?: string;
  /** Text shown in the hover preview. */
  description?: string;
  /** Logo in the chip and the preview; falls back to the first letter. */
  faviconUrl?: string;
  /** A custom logo (e.g. a monochrome SVG) for the chip and the preview. Wins over `faviconUrl`. */
  icon?: ReactNode;
  /** Link or file. Defaults to "url" when `href` is set. */
  sourceType?: ChatSourceType;
  /** Mounts the hover preview for URL sources. Defaults to true with a title or description. */
  enablePreview?: boolean;
}) {
  const type = sourceType ?? (href ? "url" : "document");
  const hasPreview =
    type === "url" && (enablePreview ?? Boolean(title || description));
  const content = children ?? (
    <>
      <ChatSourceTrigger />
      {hasPreview && <ChatSourcePreview />}
    </>
  );
  return (
    <ChatSourceContext
      value={{
        href,
        title,
        description,
        faviconUrl,
        icon,
        sourceType: type,
        hasPreview,
      }}
    >
      <span
        data-slot="chat-source"
        data-source-type={type}
        className={cn(
          "inline-flex h-6 max-w-full items-center align-middle",
          className,
        )}
        {...props}
      >
        {hasPreview ? <HoverCard>{content}</HoverCard> : content}
      </span>
    </ChatSourceContext>
  );
}

const chipClassName =
  "inline-flex h-6 max-w-full items-center gap-1 rounded-full border border-border bg-default ps-1 pe-2 text-xs whitespace-nowrap text-foreground/86 no-underline transition-colors duration-150 [&_[data-slot=chat-source-icon-fallback]]:bg-surface";

const linkChipClassName =
  "cursor-(--cursor-interactive) no-highlight outline-none hover:bg-default-hover focus-visible:focus-ring";

// The chip: a link for URL sources, plain text for documents. Children replace
// the default icon and title.
function ChatSourceTrigger({
  className,
  children,
  ...props
}: ComponentProps<"a">) {
  const { href, sourceType, hasPreview } = use(ChatSourceContext);
  const content = children ?? (
    <>
      <ChatSourceIcon />
      <ChatSourceTitle />
    </>
  );
  if (sourceType === "document") {
    return (
      <span
        data-slot="chat-source-trigger"
        className={cn(chipClassName, className)}
        {...(props as ComponentProps<"span">)}
      >
        {content}
      </span>
    );
  }
  const linkProps = {
    "data-slot": "chat-source-trigger",
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    className: cn(chipClassName, linkChipClassName, className),
    ...props,
  };
  return hasPreview ? (
    <HoverCardTrigger delay={150} closeDelay={100} {...linkProps}>
      {content}
    </HoverCardTrigger>
  ) : (
    <a {...linkProps}>{content}</a>
  );
}

// A bare 16px logo: a custom logo (`children` or the source's `icon`; draw
// monochrome SVGs with currentColor), the favicon, a file icon for documents,
// or the first letter.
function ChatSourceIcon({
  faviconUrl,
  className,
  children,
  ...props
}: ComponentProps<"span"> & {
  /** Overrides the source's `faviconUrl`. */
  faviconUrl?: string;
}) {
  const source = use(ChatSourceContext);
  const src = faviconUrl ?? source.faviconUrl;
  const logo = children ?? (faviconUrl ? undefined : source.icon);
  if (logo) {
    return (
      <span
        data-slot="chat-source-icon"
        aria-hidden="true"
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full",
          className,
        )}
        {...props}
      >
        {logo}
      </span>
    );
  }
  if (src) {
    return (
      // A plain img: favicons come from any origin, which next/image would
      // need allow-listed.
      <img
        data-slot="chat-source-icon"
        alt=""
        src={src}
        width={16}
        height={16}
        className={cn("size-4 shrink-0 object-contain", className)}
      />
    );
  }
  if (source.sourceType === "document") {
    return (
      <FileTextIcon
        data-slot="chat-source-document-icon"
        aria-hidden="true"
        className={cn("size-4 shrink-0 text-muted-foreground", className)}
      />
    );
  }
  const label = source.title ?? domainOf(source.href) ?? "S";
  return (
    <span
      data-slot="chat-source-icon-fallback"
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-default text-[10px] leading-none font-medium text-muted-foreground uppercase",
        className,
      )}
      {...props}
    >
      {label.charAt(0)}
    </span>
  );
}

// The chip label: the title, or the domain of `href`.
function ChatSourceTitle({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const { title, href } = use(ChatSourceContext);
  return (
    <span
      data-slot="chat-source-title"
      className={cn(
        "min-w-0 truncate text-start font-normal whitespace-nowrap",
        className,
      )}
      {...props}
    >
      {children ?? title ?? domainOf(href) ?? "Source"}
    </span>
  );
}

// The hover preview. Children replace the default logo, domain, title, and
// description link.
function ChatSourcePreview({
  title: titleOverride,
  description: descriptionOverride,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof HoverCardContent>, "title"> & {
  /** Overrides the source's title. */
  title?: ReactNode;
  /** Overrides the source's description. */
  description?: ReactNode;
}) {
  const source = use(ChatSourceContext);
  const domain = domainOf(source.href);
  const title = titleOverride ?? source.title ?? domain;
  const description = descriptionOverride ?? source.description;
  return (
    <HoverCardContent
      data-slot="chat-source-preview"
      className={cn("w-80", className)}
      {...props}
    >
      {children ?? (
        <a
          data-slot="chat-source-preview-link"
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col gap-1.5 rounded-lg no-underline outline-none focus-visible:focus-ring"
        >
          <span
            data-slot="chat-source-preview-header"
            className="flex items-center gap-1.5"
          >
            <ChatSourceIcon />
            <span className="truncate text-sm text-foreground">{domain}</span>
          </span>
          {title && (
            <span
              data-slot="chat-source-preview-title"
              className="line-clamp-2 text-sm font-medium"
            >
              {title}
            </span>
          )}
          {description && (
            <span
              data-slot="chat-source-preview-description"
              className="line-clamp-2 text-sm text-muted-foreground"
            >
              {description}
            </span>
          )}
        </a>
      )}
    </HoverCardContent>
  );
}

// Folds many sources behind a trigger. Open state: `open`, `defaultOpen`,
// `onOpenChange`.
function ChatSources({ className, ...props }: CollapsiblePrimitive.Root.Props) {
  return (
    <Collapsible
      data-slot="chat-sources"
      className={cn("w-full", className)}
      {...props}
    />
  );
}

// A button inside a heading. Children (e.g. stacked logos and a count) sit
// before the chevron.
function ChatSourcesTrigger({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  return (
    <h3 className="m-0 w-full">
      <CollapsibleTrigger
        data-slot="chat-sources-trigger"
        className={cn(
          "inline-flex min-h-8 w-fit cursor-(--cursor-interactive) items-center gap-2 px-0 py-1 text-start text-xs font-medium text-muted-foreground transition-colors duration-100 ease-out hover:text-foreground",
          className,
        )}
        {...props}
      >
        <span
          data-slot="chat-sources-trigger-label"
          className="inline-flex min-w-0 items-center gap-2"
        >
          {children}
        </span>
        <CollapsibleIndicator
          data-slot="chat-sources-indicator"
          className="ms-0 size-3.5 text-muted-foreground duration-150"
        />
      </CollapsibleTrigger>
    </h3>
  );
}

function ChatSourcesContent({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsibleContent
      data-slot="chat-sources-content"
      className={cn(
        "border-t-0 border-separator [transition:height_150ms_var(--ease-out-quad),opacity_150ms_var(--ease-out)] data-open:border-t",
        className,
      )}
      {...props}
    >
      <div className="p-2">
        <div data-slot="chat-sources-content-body" className="pt-2">
          {children}
        </div>
      </div>
    </CollapsibleContent>
  );
}

interface ChatSourcesToggleState {
  hiddenCount: number;
  showAll: boolean;
}

function defaultToggle({ hiddenCount, showAll }: ChatSourcesToggleState) {
  return showAll ? (
    "Show less"
  ) : (
    <>
      +{hiddenCount} more<span className="sr-only"> sources</span>
    </>
  );
}

// A wrapping row of sources. With `maxVisible` it shows that many, then a
// "+N more" chip that reveals the rest in place and turns into "Show less".
function ChatSourcesList({
  maxVisible,
  defaultShowAll = false,
  showAll: showAllProp,
  onShowAllChange,
  renderToggle = defaultToggle,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** Shows this many sources, then a "+N more" chip. */
  maxVisible?: number;
  /** Whether every source shows at first. */
  defaultShowAll?: boolean;
  /** Whether every source shows (controlled). */
  showAll?: boolean;
  /** Called when the chip toggles the list. */
  onShowAllChange?: (showAll: boolean) => void;
  /** Label of the chip; it is also its accessible name. */
  renderToggle?: (state: ChatSourcesToggleState) => ReactNode;
}) {
  const [showAllState, setShowAllState] = useState(defaultShowAll);
  const showAll = showAllProp ?? showAllState;
  const items = Children.toArray(children);
  const limit =
    maxVisible === undefined
      ? items.length
      : Math.max(0, Math.floor(maxVisible));
  const hiddenCount = Math.max(0, items.length - limit);
  const toggle = () => {
    setShowAllState(!showAll);
    onShowAllChange?.(!showAll);
  };
  return (
    <div
      data-slot="chat-sources-list"
      className={cn("flex flex-wrap items-center gap-2", className)}
      {...props}
    >
      {showAll ? items : items.slice(0, limit)}
      {hiddenCount > 0 && (
        <button
          type="button"
          data-slot="chat-sources-toggle"
          aria-expanded={showAll}
          onClick={toggle}
          className="inline-flex h-6 shrink-0 cursor-(--cursor-interactive) items-center rounded-full border border-border bg-transparent px-2 text-xs whitespace-nowrap text-muted-foreground no-highlight outline-none transition-colors duration-150 hover:bg-default-hover hover:text-foreground focus-visible:focus-ring"
        >
          {renderToggle({ hiddenCount, showAll })}
        </button>
      )}
    </div>
  );
}

export {
  ChatSource,
  ChatSourceIcon,
  ChatSourcePreview,
  ChatSources,
  ChatSourcesContent,
  ChatSourcesList,
  ChatSourcesTrigger,
  ChatSourceTitle,
  ChatSourceTrigger,
};

"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { mergeProps } from "@base-ui/react/merge-props";
import type { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import {
  Children,
  type ComponentProps,
  createContext,
  isValidElement,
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
//
// Composition:
//   <ChatSource>
//     <ChatSourceTrigger href="https://react.dev">
//       <ChatSourceIcon><ReactLogo /></ChatSourceIcon>
//       <ChatSourceTitle>React</ChatSourceTitle>
//     </ChatSourceTrigger>
//     <ChatSourcePreview>
//       <ChatSourcePreviewLink href="https://react.dev">
//         <ChatSourcePreviewHeader>…logo… <ChatSourcePreviewDomain /></ChatSourcePreviewHeader>
//         <ChatSourcePreviewTitle /> <ChatSourcePreviewDescription />
//       </ChatSourcePreviewLink>
//     </ChatSourcePreview>
//   </ChatSource>

// A cited link or file: owns the hover-preview state (`open`, `defaultOpen`,
// `onOpenChange`). Renders only inline elements, so it can sit in a paragraph.
function ChatSource({
  open,
  defaultOpen,
  onOpenChange,
  className,
  children,
  ...props
}: ComponentProps<"span"> &
  Pick<
    PreviewCardPrimitive.Root.Props,
    "open" | "defaultOpen" | "onOpenChange"
  >) {
  return (
    <span
      data-slot="chat-source"
      className={cn(
        "inline-flex h-6 max-w-full items-center align-middle",
        className,
      )}
      {...props}
    >
      <HoverCard
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange}
      >
        {children}
      </HoverCard>
    </span>
  );
}

const chipClassName =
  "inline-flex h-6 max-w-full items-center gap-1 rounded-full border border-border bg-default ps-1 pe-2 text-xs whitespace-nowrap text-foreground/86 no-underline transition-colors duration-150 [&_[data-slot=chat-source-icon-fallback]]:bg-surface";

const linkChipClassName =
  "cursor-(--cursor-interactive) no-highlight outline-none hover:bg-default-hover focus-visible:focus-ring";

// The chip and the hover-preview trigger. With `href` it's a link that opens
// in a new tab; without, a plain `span` (a document). `render` swaps the
// element.
function ChatSourceTrigger({
  href,
  target = "_blank",
  rel = "noopener noreferrer",
  delay = 150,
  closeDelay = 100,
  render,
  className,
  ...props
}: PreviewCardPrimitive.Trigger.Props) {
  return (
    <HoverCardTrigger
      data-slot="chat-source-trigger"
      delay={delay}
      closeDelay={closeDelay}
      render={render ?? (href ? undefined : <span />)}
      className={cn(chipClassName, href && linkChipClassName, className)}
      {...(href ? { href, target, rel } : {})}
      {...props}
    />
  );
}

// A bare 16px logo: an `svg` (draw monochrome marks with currentColor), an
// `img` favicon, or an icon such as lucide's FileTextIcon for documents.
function ChatSourceIcon({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-icon"
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center [&>img]:size-full [&>img]:object-contain [&>svg]:size-full",
        className,
      )}
      {...props}
    />
  );
}

// A 16px first-letter badge for sources without a logo.
function ChatSourceIconFallback({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-icon-fallback"
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-default text-[10px] leading-none font-medium text-muted-foreground uppercase",
        className,
      )}
      {...props}
    />
  );
}

// The chip label.
function ChatSourceTitle({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-title"
      className={cn(
        "min-w-0 truncate text-start font-normal whitespace-nowrap",
        className,
      )}
      {...props}
    />
  );
}

// The hover preview card.
function ChatSourcePreview({
  className,
  ...props
}: ComponentProps<typeof HoverCardContent>) {
  return (
    <HoverCardContent
      data-slot="chat-source-preview"
      className={cn("w-80", className)}
      {...props}
    />
  );
}

// The preview's body: a column that links to the source (new tab). `render`
// swaps the element, e.g. `<div />` for a preview that isn't a link.
function ChatSourcePreviewLink({
  href,
  target = "_blank",
  rel = "noopener noreferrer",
  render,
  className,
  ...props
}: useRender.ComponentProps<"a">) {
  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(
      {
        ...(href ? { href, target, rel } : {}),
        className: cn(
          "flex flex-col gap-1.5 rounded-lg no-underline outline-none focus-visible:focus-ring",
          className,
        ),
      },
      props,
    ),
    state: { slot: "chat-source-preview-link" },
  });
}

// A row for the logo and the domain.
function ChatSourcePreviewHeader({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-preview-header"
      className={cn("flex items-center gap-1.5", className)}
      {...props}
    />
  );
}

function ChatSourcePreviewDomain({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-preview-domain"
      className={cn("truncate text-sm text-foreground", className)}
      {...props}
    />
  );
}

function ChatSourcePreviewTitle({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-preview-title"
      className={cn("line-clamp-2 text-sm font-medium", className)}
      {...props}
    />
  );
}

function ChatSourcePreviewDescription({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-source-preview-description"
      className={cn("line-clamp-2 text-sm text-muted-foreground", className)}
      {...props}
    />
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

interface ChatSourcesListContextValue {
  /** How many sources `maxVisible` hides (0 when nothing is cut). */
  hiddenCount: number;
  /** Whether every source shows. */
  showAll: boolean;
  setShowAll: (showAll: boolean) => void;
}

const ChatSourcesListContext =
  createContext<ChatSourcesListContextValue | null>(null);

// The list's collapse state, for a custom `ChatSourcesMore` label.
function useChatSourcesList() {
  const context = use(ChatSourcesListContext);
  if (!context) {
    throw new Error("useChatSourcesList must be used within ChatSourcesList");
  }
  return context;
}

// A wrapping row of sources. With `maxVisible` it shows that many and hides
// the rest until a `ChatSourcesMore` child shows them. Every child except
// `ChatSourcesMore` counts as a source.
function ChatSourcesList({
  maxVisible,
  defaultShowAll = false,
  showAll: showAllProp,
  onShowAllChange,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** Shows this many sources; `ChatSourcesMore` reveals the rest. */
  maxVisible?: number;
  /** Whether every source shows at first. */
  defaultShowAll?: boolean;
  /** Whether every source shows (controlled). */
  showAll?: boolean;
  /** Called when `ChatSourcesMore` toggles the list. */
  onShowAllChange?: (showAll: boolean) => void;
}) {
  const [showAllState, setShowAllState] = useState(defaultShowAll);
  const showAll = showAllProp ?? showAllState;
  const nodes = Children.toArray(children);
  const isMore = (node: ReactNode) =>
    isValidElement(node) && node.type === ChatSourcesMore;
  const sourceCount = nodes.filter((node) => !isMore(node)).length;
  const limit =
    maxVisible === undefined
      ? sourceCount
      : Math.max(0, Math.floor(maxVisible));
  const hiddenCount = Math.max(0, sourceCount - limit);
  let index = 0;
  const visible = nodes.filter(
    (node) => showAll || isMore(node) || index++ < limit,
  );
  const setShowAll = (next: boolean) => {
    setShowAllState(next);
    onShowAllChange?.(next);
  };
  return (
    <ChatSourcesListContext value={{ hiddenCount, showAll, setShowAll }}>
      <div
        data-slot="chat-sources-list"
        className={cn("flex flex-wrap items-center gap-2", className)}
        {...props}
      >
        {visible}
      </div>
    </ChatSourcesListContext>
  );
}

// The "+N more" chip: shows the hidden sources in place and turns into
// "Show less". Renders nothing when no source is hidden. Children replace the
// default label, which is also its accessible name.
function ChatSourcesMore({
  className,
  children,
  onClick,
  ...props
}: ComponentProps<"button">) {
  const { hiddenCount, showAll, setShowAll } = useChatSourcesList();
  const t = useTranslations("ui.chatSource");
  if (hiddenCount === 0) return null;
  return (
    <button
      type="button"
      data-slot="chat-sources-more"
      aria-expanded={showAll}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) setShowAll(!showAll);
      }}
      className={cn(
        "inline-flex h-6 shrink-0 cursor-(--cursor-interactive) items-center rounded-full border border-border bg-transparent px-2 text-xs whitespace-nowrap text-muted-foreground no-highlight outline-none transition-colors duration-150 hover:bg-default-hover hover:text-foreground focus-visible:focus-ring",
        className,
      )}
      {...props}
    >
      {children ??
        (showAll
          ? t("showLess")
          : t.rich("more", {
              count: hiddenCount,
              sr: (chunks) => <span className="sr-only">{chunks}</span>,
            }))}
    </button>
  );
}

export {
  ChatSource,
  ChatSourceIcon,
  ChatSourceIconFallback,
  ChatSourcePreview,
  ChatSourcePreviewDescription,
  ChatSourcePreviewDomain,
  ChatSourcePreviewHeader,
  ChatSourcePreviewLink,
  ChatSourcePreviewTitle,
  ChatSources,
  ChatSourcesContent,
  ChatSourcesList,
  ChatSourcesMore,
  ChatSourcesTrigger,
  ChatSourceTitle,
  ChatSourceTrigger,
  useChatSourcesList,
};

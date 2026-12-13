"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import {
  type ComponentProps,
  type KeyboardEvent,
  useRef,
  useState,
} from "react";

// HeroUI Pro Chat List View: thread rows for chat sidebars and conversation
// pickers, on HeroUI's ListView (secondary variant).
// - Rows: 16px × 12px padding, 12px gap, 14px text, a 1px bottom separator
//   (`separator-tertiary` at 50%) except on the last row, no radius. Hover
//   fills `default` at 50%; a selected row is `primary-soft` (hover
//   `primary-soft-hover`). Keyboard focus draws a 2px inset focus ring.
//   No transitions, like HeroUI.
// - Content: a 16px muted icon, a 14px medium title over a 12px muted preview
//   (2px apart, both truncated), and 11px muted meta at the end.
// - `density="compact"` hides the preview and the meta.
// - Keyboard, like React Aria's GridList: the list is one tab stop that
//   focuses the selected (or last focused, or first) row; ArrowUp/ArrowDown,
//   Home/End and PageUp/PageDown move between rows; Enter/Space activate the
//   row; ArrowRight moves into a row's actions and ArrowLeft back out.
// Additions to HeroUI: `ChatListViewAction`, a trailing slot (e.g. a dropdown
// menu) that appears while the row is hovered or focused, or always on touch.

const ROW_SELECTOR =
  '[data-slot="chat-list-view-item"]:not([aria-disabled="true"])';
const ACTION_SELECTOR =
  '[data-slot="chat-list-view-action"] :is(button:not(:disabled), a[href], input, [tabindex])';

function ChatListView({
  density = "comfortable",
  className,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: ComponentProps<"div"> & {
  /** Row density. Compact hides the preview and the meta. */
  density?: "comfortable" | "compact";
}) {
  const [hasFocus, setHasFocus] = useState(false);
  const lastFocused = useRef<HTMLElement | null>(null);

  const rows = (root: HTMLElement) =>
    Array.from(root.querySelectorAll<HTMLElement>(ROW_SELECTOR));

  return (
    <div
      data-slot="chat-list-view"
      data-density={density}
      role="grid"
      tabIndex={hasFocus ? -1 : 0}
      className={cn(
        "group/chat-list-view relative min-h-0 w-full outline-none",
        className,
      )}
      onFocus={(event) => {
        onFocus?.(event);
        const root = event.currentTarget;
        setHasFocus(true);
        if (event.target === root) {
          // Tabbing in: land on the selected, last focused, or first row.
          const all = rows(root);
          const target =
            all.find((row) => row.hasAttribute("data-selected")) ??
            (lastFocused.current && all.includes(lastFocused.current)
              ? lastFocused.current
              : all[0]);
          target?.focus();
          return;
        }
        const row = (event.target as HTMLElement).closest<HTMLElement>(
          ROW_SELECTOR,
        );
        if (row && root.contains(row)) lastFocused.current = row;
      }}
      onBlur={(event) => {
        onBlur?.(event);
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setHasFocus(false);
        }
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented) handleKeyDown(event, rows);
      }}
      {...props}
    />
  );
}

function handleKeyDown(
  event: KeyboardEvent<HTMLDivElement>,
  rows: (root: HTMLElement) => HTMLElement[],
) {
  const root = event.currentTarget;
  const target = event.target as HTMLElement;
  // Portaled popups (a row's menu) bubble through React: ignore them.
  if (!root.contains(target)) return;
  const row = target.closest<HTMLElement>('[data-slot="chat-list-view-item"]');
  if (!row) return;
  const onRow = target === row;
  const all = rows(root);
  const index = all.indexOf(row);
  const move = (next: HTMLElement | undefined) => {
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  switch (event.key) {
    case "ArrowDown":
      move(all[Math.min(index + 1, all.length - 1)]);
      break;
    case "ArrowUp":
      move(all[Math.max(index - 1, 0)]);
      break;
    case "Home":
      move(all[0]);
      break;
    case "End":
      move(all.at(-1));
      break;
    case "PageDown":
      move(all[Math.min(index + 10, all.length - 1)]);
      break;
    case "PageUp":
      move(all[Math.max(index - 10, 0)]);
      break;
    case "ArrowRight":
    case "ArrowLeft": {
      const forward =
        (event.key === "ArrowRight") !==
        (getComputedStyle(root).direction === "rtl");
      const inner = Array.from(
        row.querySelectorAll<HTMLElement>(ACTION_SELECTOR),
      );
      const position = onRow ? -1 : inner.indexOf(target);
      const nextIndex = forward ? position + 1 : position - 1;
      if (nextIndex < 0) move(onRow ? undefined : row);
      else move(inner[nextIndex]);
      break;
    }
    case "Enter":
    case " ": {
      if (!onRow) return;
      event.preventDefault();
      const content = row.querySelector<HTMLElement>(
        '[data-slot="chat-list-view-item-content"]',
      );
      (content instanceof HTMLAnchorElement ? content : row).click();
      break;
    }
  }
}

// A thread row. Handle `onClick` to open the thread, or render
// `ChatListViewItemContent` as a link.
function ChatListViewItem({
  selected,
  disabled = false,
  textValue,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  /** Marks the open thread. */
  selected?: boolean;
  disabled?: boolean;
  /** Accessible label of the row, e.g. the title and preview. */
  textValue?: string;
}) {
  return (
    <div
      data-slot="chat-list-view-item"
      role="row"
      tabIndex={-1}
      aria-label={textValue}
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-selected={selected || undefined}
      className={cn(
        "group/chat-list-view-item chat-list-view-row relative flex cursor-(--cursor-interactive) items-center gap-3 border-b border-separator-tertiary/50 bg-transparent px-4 py-3 pe-[calc(1rem_+_var(--chat-list-view-actions)_*_1.75rem)] text-sm no-highlight outline-none last:border-b-0 hover:bg-default/50 focus-visible:shadow-[inset_0_0_0_2px_var(--focus)] aria-disabled:status-disabled data-[selected]:bg-primary-soft data-[selected]:hover:bg-primary-soft-hover",
        className,
      )}
      {...props}
    >
      <div role="gridcell" className="contents">
        {children}
      </div>
    </div>
  );
}

// Wraps the icon, text, and meta. Pass `render={<Link href="…" />}` to make
// the row a link; it stays out of the tab order, since the row takes focus.
function ChatListViewItemContent({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        tabIndex: render ? -1 : undefined,
        className: cn(
          "flex min-w-0 flex-1 items-center gap-3 text-inherit no-underline outline-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: "chat-list-view-item-content" },
  });
}

function ChatListViewIcon({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-list-view-icon"
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function ChatListViewText({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-list-view-text"
      className={cn("flex min-w-0 flex-col", className)}
      {...props}
    />
  );
}

function ChatListViewTitle({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-list-view-title"
      className={cn("truncate text-sm font-medium text-foreground", className)}
      {...props}
    />
  );
}

function ChatListViewPreview({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="chat-list-view-preview"
      className={cn(
        "mt-0.5 truncate text-xs text-muted-foreground group-data-[density=compact]/chat-list-view:hidden",
        className,
      )}
      {...props}
    />
  );
}

// Date or unread count at the end of the row.
function ChatListViewMeta({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-list-view-meta"
      className={cn(
        "ms-auto shrink-0 ps-2 text-[11px] leading-[calc(20/14)] text-muted-foreground opacity-[calc(1_-_var(--chat-list-view-actions,0))] transition-opacity duration-150 ease-out group-data-[density=compact]/chat-list-view:hidden motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

// Trailing row actions, over the end of the row (`chat-list-view-row` in
// globals.css). Shown while the row is hovered or holds focus, while its menu
// is open, and always on touch screens; the meta fades out meanwhile. Give its buttons
// `tabIndex={-1}`: ArrowRight reaches them from the row. Clicks inside don't
// reach the row.
function ChatListViewAction({
  className,
  onClick,
  ...props
}: ComponentProps<"div">) {
  return (
    // The click handler only stops clicks (including from the portaled menu)
    // from activating the row.
    <div
      data-slot="chat-list-view-action"
      className={cn(
        "absolute inset-y-0 end-3 flex items-center gap-1 opacity-(--chat-list-view-actions) transition-opacity duration-150 ease-out motion-reduce:transition-none",
        className,
      )}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.(event);
      }}
      {...props}
    />
  );
}

export {
  ChatListView,
  ChatListViewAction,
  ChatListViewIcon,
  ChatListViewItem,
  ChatListViewItemContent,
  ChatListViewMeta,
  ChatListViewPreview,
  ChatListViewText,
  ChatListViewTitle,
};

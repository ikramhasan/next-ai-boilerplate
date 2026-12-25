"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  DownloadIcon,
  EllipsisIcon,
  FileCodeIcon,
  FileIcon,
  FileTextIcon,
  FileTypeIcon,
  GlobeIcon,
  ListTreeIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import type { ChatListItem } from "@/lib/chat-ui/chat-list";
import type { ChatExportFormat } from "@/lib/chat-ui/export-chat";
import { groupChats } from "@/lib/chat-ui/group-chats";

/*
 * The conversation list in the sidebar, grouped by recency (pinned, today,
 * yesterday, previous 7 and 30 days, older). Each row links to its chat (a
 * plain click opens it in place, `onOpen`) and
 * shows a spinner while an answer is being written and a dot when one
 * finished unread, and a quiet icon when the chat is shared (anyone with the
 * link, or invited people); its menu renames inline, shares, pins, archives,
 * exports and deletes, and for an admin opens its run details.
 * More rows show as the end scrolls into view. Presentational.
 */

export interface ConversationListActions {
  onRename: (id: string, title: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onArchive: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
  /** Opens the share dialog. */
  onShare: (id: string) => void;
  onExport: (id: string, format: ChatExportFormat) => void;
  /** Opens the run details (offered with `runDetailsLabel` only). */
  onRunDetails: (id: string) => void;
  /**
   * Opens the chat in place (a plain click; other clicks follow the link).
   * Without it the link navigates.
   */
  onOpen?: (id: string) => void;
  /** The pointer or focus is on a row: its chat may be opened next. */
  onPrefetch?: (id: string) => void;
}

/** A chat's title, or "New chat" while it has none. */
export function useChatTitle(): (title: string | null) => string {
  const t = useTranslations("shell.list");
  return (title) => title ?? t("untitled");
}

function RowStatus({ item }: { item: ChatListItem }) {
  const t = useTranslations("shell.list");
  if (item.running) {
    return (
      <span
        data-slot="chat-status"
        data-status="running"
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <Spinner size="sm" className="size-3.5 text-muted-foreground" />
        <span className="sr-only">{t("running")}</span>
      </span>
    );
  }
  if (item.unread) {
    return (
      <span
        data-slot="chat-status"
        data-status="unread"
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span className="size-2 rounded-full bg-primary" />
        <span className="sr-only">{t("unread")}</span>
      </span>
    );
  }
  return null;
}

const SHARING = {
  public: { Icon: GlobeIcon, label: "sharedPublic" },
  restricted: { Icon: UsersIcon, label: "sharedRestricted" },
} as const;

/** After the title (it never covers the status slot or the menu button). */
function SharingMarker({ sharing }: { sharing: ChatListItem["sharing"] }) {
  const t = useTranslations("shell.list");
  if (!sharing) {
    return null;
  }
  const { Icon, label } = SHARING[sharing];
  return (
    <span data-slot="chat-sharing" data-sharing={sharing} className="contents">
      <Icon
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span className="sr-only">{t(label)}</span>
    </span>
  );
}

function RenameField({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (title: string | null) => void;
}) {
  const t = useTranslations("shell.list");
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (value: string | null) => {
    if (!done.current) {
      done.current = true;
      onDone(value);
    }
  };
  return (
    <input
      ref={ref}
      aria-label={t("titleLabel")}
      defaultValue={initial}
      maxLength={120}
      className="h-9 w-full min-w-0 rounded-2xl bg-field px-2 text-base text-field-foreground outline-none focus-visible:focus-field-ring md:text-sm"
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          finish(event.currentTarget.value);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(null);
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}

function RowMenu({
  item,
  onStartRename,
  actions,
  runDetailsLabel,
}: {
  item: ChatListItem;
  onStartRename: () => void;
  actions: ConversationListActions;
  runDetailsLabel?: string;
}) {
  const t = useTranslations("shell.list");
  const chatTitle = useChatTitle();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuAction
            showOnHover
            aria-label={t("options", { title: chatTitle(item.title) })}
          />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" className="min-w-44">
        {item.archived ? (
          <DropdownMenuItem onClick={() => actions.onArchive(item.id, false)}>
            <ArchiveRestoreIcon />
            {t("unarchive")}
          </DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem onClick={() => actions.onShare(item.id)}>
              <UserPlusIcon />
              {t("share")}
              {item.sharing ? (
                <span className="ms-auto ps-3 text-xs text-muted-foreground">
                  {item.sharing === "public"
                    ? t("sharedPublicShort")
                    : t("sharedRestrictedShort")}
                </span>
              ) : null}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onStartRename}>
              <PencilIcon />
              {t("rename")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => actions.onPin(item.id, !item.pinned)}
            >
              {item.pinned ? <PinOffIcon /> : <PinIcon />}
              {item.pinned ? t("unpin") : t("pin")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.onArchive(item.id, true)}>
              <ArchiveIcon />
              {t("archive")}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <DownloadIcon />
            {t("export")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem
              onClick={() => actions.onExport(item.id, "markdown")}
            >
              <FileTextIcon />
              {t("exportMarkdown")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.onExport(item.id, "pdf")}>
              <FileIcon />
              {t("exportPdf")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.onExport(item.id, "docx")}>
              <FileTypeIcon />
              {t("exportDocx")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.onExport(item.id, "html")}>
              <FileCodeIcon />
              {t("exportHtml")}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {runDetailsLabel ? (
          <DropdownMenuItem onClick={() => actions.onRunDetails(item.id)}>
            <ListTreeIcon />
            {runDetailsLabel}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => actions.onDelete(item.id)}
        >
          <Trash2Icon />
          {t("delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Memoised: revealing 30 more rows, a switch (the active row) or one
 * chat's change re-renders the list, and each row holds a menu; only the
 * rows whose chat, active state or actions changed render again. (The
 * list's rows keep their objects until their chat changes.)
 */
const ConversationRow = memo(function ConversationRow({
  item,
  active,
  actions,
  runDetailsLabel,
}: {
  item: ChatListItem;
  active: boolean;
  actions: ConversationListActions;
  runDetailsLabel?: string;
}) {
  const [renaming, setRenaming] = useState(false);
  const title = useChatTitle()(item.title);
  if (renaming) {
    return (
      <SidebarMenuItem data-chat-id={item.id}>
        <RenameField
          initial={item.title ?? ""}
          onDone={(next) => {
            setRenaming(false);
            if (next !== null && next.trim() !== (item.title ?? "")) {
              actions.onRename(item.id, next);
            }
          }}
        />
      </SidebarMenuItem>
    );
  }
  return (
    <SidebarMenuItem data-chat-id={item.id}>
      <SidebarMenuButton
        isActive={active}
        render={
          <Link
            href={`/chat/${item.id}`}
            aria-current={active ? "page" : undefined}
            // Opened from the local replica: nothing to fetch ahead.
            prefetch={false}
            onNavigate={(event) => {
              const open = actions.onOpen;
              if (open) {
                event.preventDefault();
                open(item.id);
              }
            }}
            onPointerEnter={() => actions.onPrefetch?.(item.id)}
            onFocus={() => actions.onPrefetch?.(item.id)}
          />
        }
        className="max-md:group-has-data-[slot=chat-status]/menu-item:pe-14"
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span
            data-untitled={item.title === null || undefined}
            className="min-w-0 truncate transition-colors duration-200 data-untitled:text-muted-foreground"
          >
            {title}
          </span>
          <SharingMarker sharing={item.sharing} />
        </span>
      </SidebarMenuButton>
      {/* On desktop the menu button takes this spot on hover and focus. */}
      <span className="pointer-events-none absolute top-2.5 right-9 transition-opacity duration-150 group-data-[collapsible=icon]:hidden md:right-2.5 md:group-focus-within/menu-item:opacity-0 md:group-hover/menu-item:opacity-0 md:peer-data-active/menu-button:opacity-0">
        <RowStatus item={item} />
      </span>
      <RowMenu
        item={item}
        actions={actions}
        runDetailsLabel={runDetailsLabel}
        onStartRename={() => setRenaming(true)}
      />
    </SidebarMenuItem>
  );
});

// Fixed widths: the skeleton is part of the prerendered shell.
const SKELETON_WIDTHS = [72, 58, 84, 66, 77, 61, 89, 55, 70, 81];

export function ConversationListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-0.5 px-0" aria-hidden="true">
      <Skeleton className="mx-2 mt-2 mb-2.5 h-3 w-16" />
      {SKELETON_WIDTHS.slice(0, rows).map((width) => (
        <div key={width} className="flex h-9 items-center px-2">
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
        </div>
      ))}
    </div>
  );
}

function LoadMoreSentinel({
  onVisible,
  loading,
}: {
  onVisible: () => void;
  loading: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useRef(onVisible);
  visible.current = onVisible;
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          visible.current();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="flex min-h-9 items-center justify-center">
      {loading ? <Spinner size="sm" className="text-muted-foreground" /> : null}
    </div>
  );
}

export function ConversationList({
  items,
  activeId,
  now,
  timeZone,
  hasMore,
  loadingMore = false,
  onLoadMore,
  actions,
  runDetailsLabel,
  empty,
}: {
  items: readonly ChatListItem[];
  activeId: string | null;
  now: Date;
  timeZone: string;
  hasMore: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  actions: ConversationListActions;
  /**
   * The menu's "Run details": admin text the server sends to admins only.
   * Without it the menu has no such entry.
   */
  runDetailsLabel?: string;
  empty?: ReactNode;
}) {
  const t = useTranslations("shell.list");
  if (items.length === 0) {
    return empty ?? null;
  }
  const groups = groupChats(items, now, timeZone);
  return (
    <nav aria-label={t("label")} className="flex flex-col">
      {groups.map((group) => (
        <SidebarGroup key={group.key} data-group={group.key}>
          <SidebarGroupLabel
            render={(props) => <h2 {...props}>{t(`groups.${group.key}`)}</h2>}
          />
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) => (
                <ConversationRow
                  key={item.id}
                  item={item}
                  active={item.id === activeId}
                  actions={actions}
                  runDetailsLabel={runDetailsLabel}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
      {hasMore && onLoadMore ? (
        <LoadMoreSentinel onVisible={onLoadMore} loading={loadingMore} />
      ) : null}
    </nav>
  );
}

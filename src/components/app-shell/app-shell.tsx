"use client";

import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { ShareDialog } from "@/components/share/share-dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { EMPTY_LIST } from "@/lib/chat-ui/chat-list";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";
import { AnnouncementSlot } from "./announcement-banner";
import { AppSidebar } from "./app-sidebar";
import { ArchivedDialog } from "./archived-dialog";
import { useConversationActions } from "./conversation-list-container";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { SearchDialog } from "./search-dialog";
import { type ShellActions, ShellContext } from "./shell-context";
import { ShortcutsDialog, useAppShortcuts } from "./shortcuts";
import { sidebarCookieOpen } from "./sidebar-state";

/*
 * The signed-in app's frame, shared by chat, usage and settings: the
 * sidebar (its list and account menu stream in as slots), the page, and
 * the app-wide dialogs (search, archived chats, keyboard shortcuts, sharing
 * a chat) with their shortcuts, and the announcement slot each page's
 * header shows. The sidebar's collapsed state is remembered
 * in a cookie
 * and applied before the first paint (see `sidebar-state.tsx`).
 */

function ShellDialogs({
  search,
  archived,
  shortcuts,
  share,
  setSearch,
  setArchived,
  setShortcuts,
  setShare,
}: {
  search: boolean;
  archived: boolean;
  shortcuts: boolean;
  share: { chatId: string | null; open: boolean };
  setSearch: (open: boolean) => void;
  setArchived: (open: boolean) => void;
  setShortcuts: (open: boolean) => void;
  setShare: (share: { chatId: string | null; open: boolean }) => void;
}) {
  const app = useChatApp();
  const recent = useSyncExternalStore(
    app.list.subscribe,
    app.list.getSnapshot,
    () => EMPTY_LIST,
  ).items;
  const actions = useConversationActions();
  const deleting = useSyncExternalStore(
    app.archived.subscribe,
    app.archived.getSnapshot,
    () => EMPTY_LIST,
  ).items.find((item) => item.id === actions.deleting);
  return (
    <>
      <SearchDialog
        open={search}
        onOpenChange={setSearch}
        recent={recent}
        onSelect={(id, messageId) =>
          app.openChat(
            id,
            messageId
              ? `?${new URLSearchParams({ [FOCUS_MESSAGE_PARAM]: messageId })}`
              : "",
          )
        }
        onNewChat={app.startNewChat}
      />
      <ArchivedDialog
        open={archived}
        onOpenChange={setArchived}
        onOpen={(id) => {
          setArchived(false);
          actions.onOpen?.(id);
        }}
        onUnarchive={(id) => actions.onArchive(id, false)}
        onDelete={actions.onDelete}
      />
      <DeleteChatDialog
        open={actions.deleting !== null}
        title={deleting?.title ?? null}
        onConfirm={actions.confirmDelete}
        onCancel={actions.cancelDelete}
      />
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
      <ShareDialog
        chatId={share.chatId}
        open={share.open}
        // The chat stays while the dialog closes, so its content holds.
        onOpenChange={(open) => setShare({ chatId: share.chatId, open })}
      />
    </>
  );
}

export function AppShell({
  list,
  credits,
  account,
  announcement,
  children,
}: {
  list: ReactNode;
  /** The credit meter, above the account menu. */
  credits?: ReactNode;
  account: ReactNode;
  /** The live announcement; each page's `AppHeader` shows it. */
  announcement?: ReactNode;
  children: ReactNode;
}) {
  const app = useChatApp();
  // The server renders expanded; hydration reads the cookie, matching the
  // DOM that `SidebarStateScript` already corrected before the first paint.
  const [open, setOpen] = useState(() =>
    typeof document === "undefined" ? true : sidebarCookieOpen(),
  );
  const [search, setSearch] = useState(false);
  const [archived, setArchived] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [share, setShare] = useState<{ chatId: string | null; open: boolean }>({
    chatId: null,
    open: false,
  });
  // No width animation for the remembered state on load, only for toggles.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useAppShortcuts({
    onNewChat: app.startNewChat,
    onSearch: () => setSearch(true),
    onHelp: () => setShortcuts(true),
  });

  const actions: ShellActions = {
    openSearch: () => setSearch(true),
    openArchived: () => setArchived(true),
    openShortcuts: () => setShortcuts(true),
    openShare: (chatId) => setShare({ chatId, open: true }),
  };

  return (
    <ShellContext value={actions}>
      <SidebarProvider
        open={open}
        onOpenChange={setOpen}
        data-settled={settled || undefined}
        className="not-data-settled:**:data-[slot=sidebar-container]:transition-none not-data-settled:**:data-[slot=sidebar-gap]:transition-none"
      >
        <AppSidebar
          list={list}
          credits={credits}
          account={account}
          onNewChat={app.startNewChat}
          onSearch={() => setSearch(true)}
        />
        <SidebarInset className="min-h-dvh">
          <AnnouncementSlot value={announcement ?? null}>
            {children}
          </AnnouncementSlot>
        </SidebarInset>
        <ShellDialogs
          search={search}
          archived={archived}
          shortcuts={shortcuts}
          share={share}
          setSearch={setSearch}
          setArchived={setArchived}
          setShortcuts={setShortcuts}
          setShare={setShare}
        />
      </SidebarProvider>
    </ShellContext>
  );
}

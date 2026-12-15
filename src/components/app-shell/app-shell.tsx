"use client";

import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useAppRouter } from "@/i18n/use-app-router";
import { chatHref } from "@/lib/chat-ui/focus-message";
import { AppSidebar } from "./app-sidebar";
import { ArchivedDialog } from "./archived-dialog";
import { useConversationActions } from "./conversation-list-container";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { SearchDialog } from "./search-dialog";
import { ShortcutsDialog, useAppShortcuts } from "./shortcuts";
import { sidebarCookieOpen } from "./sidebar-state";

/*
 * The signed-in app's frame, shared by chat, usage and settings: the
 * sidebar (its list and account menu stream in as slots), the page, and
 * the app-wide dialogs (search, archived chats, keyboard shortcuts) with
 * their shortcuts. The sidebar's collapsed state is remembered in a cookie
 * and applied before the first paint (see `sidebar-state.tsx`).
 */

interface ShellActions {
  openSearch: () => void;
  openArchived: () => void;
  openShortcuts: () => void;
}

const ShellContext = createContext<ShellActions>({
  openSearch: () => undefined,
  openArchived: () => undefined,
  openShortcuts: () => undefined,
});

export function useShell(): ShellActions {
  return use(ShellContext);
}

function ShellDialogs({
  search,
  archived,
  shortcuts,
  setSearch,
  setArchived,
  setShortcuts,
}: {
  search: boolean;
  archived: boolean;
  shortcuts: boolean;
  setSearch: (open: boolean) => void;
  setArchived: (open: boolean) => void;
  setShortcuts: (open: boolean) => void;
}) {
  const app = useChatApp();
  const router = useAppRouter();
  const recent = useSyncExternalStore(
    app.list.subscribe,
    app.list.getSnapshot,
    app.list.getSnapshot,
  ).items;
  const actions = useConversationActions();
  const deleting = useSyncExternalStore(
    app.archived.subscribe,
    app.archived.getSnapshot,
    app.archived.getSnapshot,
  ).items.find((item) => item.id === actions.deleting);
  return (
    <>
      <SearchDialog
        open={search}
        onOpenChange={setSearch}
        recent={recent}
        onSelect={(id, messageId) => router.push(chatHref(id, messageId))}
        onNewChat={app.startNewChat}
      />
      <ArchivedDialog
        open={archived}
        onOpenChange={setArchived}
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
    </>
  );
}

export function AppShell({
  list,
  credits,
  account,
  children,
}: {
  list: ReactNode;
  /** The credit meter, above the account menu. */
  credits?: ReactNode;
  account: ReactNode;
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
        <SidebarInset className="min-h-dvh">{children}</SidebarInset>
        <ShellDialogs
          search={search}
          archived={archived}
          shortcuts={shortcuts}
          setSearch={setSearch}
          setArchived={setArchived}
          setShortcuts={setShortcuts}
        />
      </SidebarProvider>
    </ShellContext>
  );
}

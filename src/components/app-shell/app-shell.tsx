"use client";

import dynamic from "next/dynamic";
import {
  type ReactNode,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { EMPTY_LIST } from "@/lib/chat-ui/chat-list";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";
import { AnnouncementSlot } from "./announcement-banner";
import { AppSidebar } from "./app-sidebar";
import { useConversationActions } from "./conversation-list-container";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { type ShellActions, ShellContext } from "./shell-context";
import { ShortcutsDialog, useAppShortcuts } from "./shortcuts";
import { sidebarCookieOpen } from "./sidebar-state";

/*
 * Dialogs no first paint shows (search brings `cmdk`, sharing its whole
 * screen): loaded once the page has settled, or when first opened if that
 * comes sooner. Until then nothing of them renders.
 */
const loadSearch = () => import("./search-dialog");
const loadArchived = () => import("./archived-dialog");
const loadShare = () => import("@/components/share/share-dialog");
const SearchDialog = dynamic(() => loadSearch().then((m) => m.SearchDialog));
const ArchivedDialog = dynamic(() =>
  loadArchived().then((m) => m.ArchivedDialog),
);
const ShareDialog = dynamic(() => loadShare().then((m) => m.ShareDialog));
/** After load, the dialogs' code is fetched once the page is idle. */
const WARM_DIALOGS_AFTER_MS = 3000;

/** True once the browser has fetched the dialogs' code (or was asked to). */
function useDialogsWarm(): boolean {
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let idle: number | undefined;
    const timer = setTimeout(() => {
      const fetchCode = () =>
        Promise.all([loadSearch(), loadArchived(), loadShare()])
          .then(() => {
            if (!cancelled) {
              setWarm(true);
            }
          })
          .catch(() => undefined);
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(fetchCode, { timeout: 5000 });
      } else {
        void fetchCode();
      }
    }, WARM_DIALOGS_AFTER_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (idle !== undefined) {
        window.cancelIdleCallback(idle);
      }
    };
  }, []);
  return warm;
}

/** Mounted from its first opening (or warm-up) on, so it can animate out. */
function useMountedFrom(open: boolean, warm: boolean): boolean {
  const [mounted, setMounted] = useState(false);
  if ((open || warm) && !mounted) {
    setMounted(true);
  }
  return mounted || open || warm;
}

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
  const warm = useDialogsWarm();
  const searchMounted = useMountedFrom(search, warm);
  const archivedMounted = useMountedFrom(archived, warm);
  const shareMounted = useMountedFrom(share.open, warm);
  return (
    <>
      {/*
        One boundary each: a dialog's code loading never hides the app, nor
        a dialog already open (the warm-up mounts the others while one is).
      */}
      <Suspense fallback={null}>
        {searchMounted ? (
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
        ) : null}
      </Suspense>
      <Suspense fallback={null}>
        {archivedMounted ? (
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
        ) : null}
      </Suspense>
      <Suspense fallback={null}>
        {shareMounted ? (
          <ShareDialog
            chatId={share.chatId}
            open={share.open}
            // The chat stays while the dialog closes, so its content holds.
            onOpenChange={(open) => setShare({ chatId: share.chatId, open })}
          />
        ) : null}
      </Suspense>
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

"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { useSidebar } from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";
import {
  type ChatListSnapshot,
  chatIdFromPath,
  LIST_PAGE_SIZE,
} from "@/lib/chat-ui/chat-list";
import { ChatExportError, downloadChatExport } from "@/lib/chat-ui/export-chat";
import type { SyncChat } from "@/lib/sync/protocol";
import {
  ConversationList,
  type ConversationListActions,
  ConversationListSkeleton,
} from "./conversation-list";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { useShell } from "./shell-context";

/*
 * The sidebar's conversation list wired to the app. The server renders its
 * first page (`SidebarConversations`), which hydrates as rendered (the
 * server's rows, clock and time zone are the server snapshots) and seeds
 * this browser's local replica before the replica's rows take over, in
 * the same order, so nothing moves unless something changed. Every change
 * goes through the replica's queue (`sync.mutate`): shown at once, sent
 * when online, and a refusal puts the server's value back with a toast
 * (`ChatAppProvider`). Archive can be undone from its toast; delete asks
 * first. Opening a chat is a shallow switch (`openChat`).
 */

const MINUTE = 60_000;

function subscribeMinute(onChange: () => void) {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
}

function currentMinute() {
  return Math.floor(Date.now() / MINUTE) * MINUTE;
}

const noSubscribe = () => () => undefined;

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function useConversationActions(): ConversationListActions & {
  deleting: string | null;
  confirmDelete: () => void;
  cancelDelete: () => void;
} {
  const t = useTranslations("shell.listActions");
  const app = useChatApp();
  const shell = useShell();
  const { setOpenMobile, isMobile } = useSidebar();
  const [deleting, setDeleting] = useState<string | null>(null);
  // The pieces used, not the app's value (which changes with every "New
  // chat"): the actions stay the same object, so the list's rows do not
  // render again.
  const { sync, openChat, registry } = app;

  // (No call to itself for the undo: the React Compiler cannot memoise a
  // function that refers to itself, and the rows need these to stay put.)
  function setArchived(chatId: string, archived: boolean) {
    sync.mutate({ name: "chat.archive", args: { chatId, archived } });
    if (archived) {
      toast.add({
        title: t("archived"),
        actionProps: {
          children: t("undo"),
          onClick: () =>
            sync.mutate({
              name: "chat.archive",
              args: { chatId, archived: false },
            }),
        },
      });
    }
  }

  function closeMobile() {
    if (isMobile) {
      setOpenMobile(false);
    }
  }

  return {
    deleting,
    onOpen: (chatId) => {
      closeMobile();
      openChat(chatId);
    },
    onPrefetch: (chatId) => sync.prefetchBody(chatId),
    onRename: (chatId, title) => {
      sync.mutate({ name: "chat.rename", args: { chatId, title } });
    },
    onPin: (chatId, pinned) => {
      sync.mutate({ name: "chat.pin", args: { chatId, pinned } });
    },
    onArchive: setArchived,
    onDelete: (chatId) => setDeleting(chatId),
    onShare: (chatId) => shell.openShare(chatId),
    onRunDetails: (chatId) => {
      closeMobile();
      shell.openRunDetails(chatId);
    },
    onExport: (chatId, format) => {
      // PDF, Word and HTML files are made on the server and take a moment:
      // say so meanwhile.
      const pending =
        format === "markdown"
          ? null
          : toast.add({
              title: t("exporting", { format }),
              type: "loading",
              timeout: 0,
            });
      downloadChatExport(chatId, format)
        .then(() => {
          if (pending) {
            toast.close(pending);
          }
        })
        .catch((error: unknown) => {
          const title =
            error instanceof ChatExportError && error.busy
              ? t("exportTooMany")
              : t("exportFailed");
          if (pending) {
            toast.update(pending, { title, type: "error", timeout: 5000 });
          } else {
            toast.add({ title, type: "error" });
          }
        });
    },
    cancelDelete: () => setDeleting(null),
    confirmDelete: () => {
      const chatId = deleting;
      setDeleting(null);
      if (!chatId) {
        return;
      }
      sync.mutate({ name: "chat.delete", args: { chatId } });
      registry.drop(chatId);
      // Read at the moment of deleting (this hook lives outside Suspense).
      if (chatIdFromPath(window.location.pathname) === chatId) {
        openChat(null);
      }
      toast.add({ title: t("deleted") });
    },
  };
}

export function ConversationListContainer({
  initial,
  timeZone: serverTimeZone,
  serverNow,
  runDetailsLabel,
}: {
  /** The first page as the server rendered it (unarchived, in order). */
  initial: SyncChat[];
  /** The zone the server grouped by (the `tz` cookie, else UTC). */
  timeZone: string;
  serverNow: number;
  /** Sent to admins only (`ConversationList`). */
  runDetailsLabel?: string;
}) {
  const t = useTranslations("shell.list");
  const app = useChatApp();
  const { list, sync } = app;
  // Hydration renders exactly what the server rendered.
  const [serverSnapshot] = useState<ChatListSnapshot>(() => ({
    items: initial,
    hasMore: initial.length >= LIST_PAGE_SIZE,
    loadingMore: false,
    ready: true,
  }));
  // Before the replica's rows are read (after hydration, in the commit
  // that follows it): they include these, so the list never empties.
  useLayoutEffect(() => {
    sync.seed(initial);
  }, [sync, initial]);
  const snapshot = useSyncExternalStore(
    list.subscribe,
    list.getSnapshot,
    () => serverSnapshot,
  );
  // The server's clock and zone until hydrated, then the browser's.
  const minute = useSyncExternalStore(
    subscribeMinute,
    currentMinute,
    () => Math.floor(serverNow / MINUTE) * MINUTE,
  );
  const timeZone = useSyncExternalStore(
    noSubscribe,
    browserTimeZone,
    () => serverTimeZone,
  );
  const pathname = usePathname();
  const actions = useConversationActions();

  if (!snapshot.ready) {
    return <ConversationListSkeleton />;
  }
  const items = snapshot.items;
  const deletingItem = items.find((item) => item.id === actions.deleting);

  return (
    <>
      <ConversationList
        items={items}
        activeId={chatIdFromPath(pathname)}
        now={new Date(minute)}
        timeZone={timeZone}
        hasMore={snapshot.hasMore}
        loadingMore={snapshot.loadingMore}
        onLoadMore={() => list.showMore()}
        actions={actions}
        runDetailsLabel={runDetailsLabel}
        empty={
          <p className="px-2 py-6 text-center text-xs text-pretty text-muted-foreground group-data-[collapsible=icon]:hidden">
            {t("empty")}
          </p>
        }
      />
      <DeleteChatDialog
        open={actions.deleting !== null}
        title={deletingItem?.title ?? null}
        onConfirm={actions.confirmDelete}
        onCancel={actions.cancelDelete}
      />
    </>
  );
}

"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { useSidebar } from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";
import { chatIdFromPath, EMPTY_LIST } from "@/lib/chat-ui/chat-list";
import { ChatExportError, downloadChatExport } from "@/lib/chat-ui/export-chat";
import {
  ConversationList,
  type ConversationListActions,
  ConversationListSkeleton,
} from "./conversation-list";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { useShell } from "./shell-context";

/*
 * The sidebar's conversation list wired to the app: it renders from this
 * browser's local replica (a skeleton until it has rows, so the server's
 * HTML and the hydrated list agree). Every change goes through the
 * replica's queue (`sync.mutate`): shown at once, sent when online, and a
 * refusal puts the server's value back with a toast (`ChatAppProvider`).
 * Archive can be undone from its toast; delete asks first. Opening a chat
 * is a shallow switch (`openChat`).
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
  const { sync } = app;

  function setArchived(chatId: string, archived: boolean) {
    sync.mutate({ name: "chat.archive", args: { chatId, archived } });
    if (archived) {
      toast.add({
        title: t("archived"),
        actionProps: {
          children: t("undo"),
          onClick: () => setArchived(chatId, false),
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
      app.openChat(chatId);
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
      app.registry.drop(chatId);
      // Read at the moment of deleting (this hook lives outside Suspense).
      if (chatIdFromPath(window.location.pathname) === chatId) {
        app.startNewChat();
      }
      toast.add({ title: t("deleted") });
    },
  };
}

export function ConversationListContainer() {
  const t = useTranslations("shell.list");
  const app = useChatApp();
  const { list } = app;
  const snapshot = useSyncExternalStore(
    list.subscribe,
    list.getSnapshot,
    () => EMPTY_LIST,
  );
  // The browser's clock and zone: the list renders only after hydration.
  const minute = useSyncExternalStore(subscribeMinute, currentMinute, () => 0);
  const timeZone = useSyncExternalStore(
    noSubscribe,
    browserTimeZone,
    () => "UTC",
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

"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { useSidebar } from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  archiveChatAction,
  deleteChatAction,
  pinChatAction,
  renameChatAction,
} from "@/lib/ai/chat/actions";
import { ChatExportError, downloadChatExport } from "@/lib/chat-ui/export-chat";
import type { ChatListPage } from "@/lib/chat-ui/list-store";
import {
  ConversationList,
  type ConversationListActions,
} from "./conversation-list";
import { DeleteChatDialog } from "./delete-chat-dialog";
import { useShell } from "./shell-context";

/*
 * The sidebar's conversation list wired to the app: the server-rendered
 * first page seeds the tab's list store (so the HTML and the hydrated list
 * match), then the store keeps it current. Every change is optimistic and
 * settles with the server's answer; archive can be undone from its toast,
 * delete asks first.
 */

const MINUTE = 60_000;

function subscribeMinute(onChange: () => void) {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
}

function currentMinute() {
  return Math.floor(Date.now() / MINUTE) * MINUTE;
}

/** "Now" for day groups: the server's time until hydrated, then a clock. */
function useNow(serverNow: number): Date {
  const minute = useSyncExternalStore(
    subscribeMinute,
    currentMinute,
    () => serverNow,
  );
  return new Date(minute);
}

function activeChatId(pathname: string | null): string | null {
  return /^\/chat\/([0-9a-f-]{36})$/i.exec(pathname ?? "")?.[1] ?? null;
}

function failed(message: string) {
  toast.add({ title: message, type: "error" });
}

export function useConversationActions(): ConversationListActions & {
  deleting: string | null;
  confirmDelete: () => void;
  cancelDelete: () => void;
} {
  const t = useTranslations("shell.listActions");
  const app = useChatApp();
  const shell = useShell();
  const router = useAppRouter();
  const { setOpenMobile, isMobile } = useSidebar();
  const [deleting, setDeleting] = useState<string | null>(null);
  const { list } = app;

  async function settle(
    id: string,
    keys: Parameters<typeof list.clearOverride>[1],
    run: () => Promise<{ ok: boolean; error?: string }>,
    message: string,
  ) {
    const result = await run().catch(() => ({ ok: false, error: message }));
    if (result.ok) {
      await app.refreshList();
      app.broadcast({ type: "list-changed" });
    } else {
      failed(result.error ?? message);
    }
    list.clearOverride(id, keys);
  }

  function setArchived(id: string, archived: boolean) {
    const store = archived ? list : app.archived;
    store.hide(id);
    list.override(id, { archived });
    archiveChatAction({ chatId: id, archived })
      .then(async (result) => {
        if (!result.ok) {
          failed(result.error);
          return;
        }
        await Promise.all([
          app.refreshList(),
          app.refreshArchived().catch(() => undefined),
        ]);
        app.broadcast({ type: "list-changed" });
        if (archived) {
          toast.add({
            title: t("archived"),
            actionProps: {
              children: t("undo"),
              onClick: () => setArchived(id, false),
            },
          });
        }
      })
      .catch(() => failed(t("archiveFailed")))
      .finally(() => {
        store.unhide(id);
        list.clearOverride(id, ["archived"]);
      });
  }

  return {
    deleting,
    onNavigate: () => {
      if (isMobile) {
        setOpenMobile(false);
      }
    },
    onRename: (id, title) => {
      list.override(id, { title: title.trim() || null });
      settle(
        id,
        ["title"],
        () => renameChatAction({ chatId: id, title }),
        t("renameFailed"),
      );
    },
    onPin: (id, pinned) => {
      list.override(id, { pinned });
      settle(
        id,
        ["pinned"],
        () => pinChatAction({ chatId: id, pinned }),
        t("pinFailed"),
      );
    },
    onArchive: setArchived,
    onDelete: (id) => setDeleting(id),
    onShare: (id) => shell.openShare(id),
    onExport: (id, format) => {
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
      downloadChatExport(id, format)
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
            failed(title);
          }
        });
    },
    cancelDelete: () => setDeleting(null),
    confirmDelete: () => {
      const id = deleting;
      setDeleting(null);
      if (!id) {
        return;
      }
      list.hide(id);
      app.archived.hide(id);
      // Read at the moment of deleting (this hook lives outside Suspense).
      if (activeChatId(window.location.pathname) === id) {
        app.startNewChat();
      }
      deleteChatAction({ chatId: id })
        .then((result) => {
          if (result.ok) {
            list.forget(id);
            app.archived.forget(id);
            app.registry.drop(id);
            app.broadcast({ type: "list-changed" });
            toast.add({ title: t("deleted") });
            router.prefetch("/");
          } else {
            list.unhide(id);
            app.archived.unhide(id);
            failed(result.error);
          }
        })
        .catch(() => {
          list.unhide(id);
          app.archived.unhide(id);
          failed(t("deleteFailed"));
        });
    },
  };
}

export function ConversationListContainer({
  initial,
  timeZone,
  serverNow,
}: {
  initial: ChatListPage;
  timeZone: string;
  serverNow: number;
}) {
  const t = useTranslations("shell.list");
  const app = useChatApp();
  const { list } = app;
  // Before anything subscribes: the server's page is the first state.
  list.seed(initial);
  // Hydration renders exactly what the server rendered, even if this tab
  // already changed the list (a message sent before this part hydrated).
  const [serverSnapshot] = useState(() => ({
    items: initial.items,
    nextCursor: initial.nextCursor,
    ready: true,
  }));
  const snapshot = useSyncExternalStore(
    list.subscribe,
    list.getSnapshot,
    () => serverSnapshot,
  );
  const now = useNow(serverNow);
  const pathname = usePathname();
  const actions = useConversationActions();
  const [loadingMore, setLoadingMore] = useState(false);

  // A newer server render (after a refresh) replaces the first page.
  const [seen, setSeen] = useState(initial);
  useEffect(() => {
    if (seen !== initial) {
      setSeen(initial);
      list.setFirstPage(initial);
    }
  }, [seen, initial, list]);

  const items = snapshot.items;
  const deletingItem = items.find((item) => item.id === actions.deleting);

  return (
    <>
      <ConversationList
        items={items}
        activeId={activeChatId(pathname)}
        now={now}
        timeZone={timeZone}
        hasMore={snapshot.nextCursor !== null}
        loadingMore={loadingMore}
        onLoadMore={() => {
          if (loadingMore) {
            return;
          }
          setLoadingMore(true);
          app
            .loadMore()
            .catch(() => undefined)
            .finally(() => setLoadingMore(false));
        }}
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

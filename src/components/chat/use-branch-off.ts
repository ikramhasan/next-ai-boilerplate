import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { toast } from "@/components/ui/toast";
import type { BranchedFrom } from "@/lib/chat-ui/chat-snapshot";
import type { SyncEngine } from "@/lib/sync/client/sync-engine";
import type { ChatBody } from "@/lib/sync/protocol";
import type { BranchOriginValue } from "./branch-origin";
import { useChatApp } from "./chat-app-provider";

/*
 * Branching off a chat at one of its answers: the server copies the
 * conversation and answers with the new chat, which opens from the replica
 * at once. Not a queued edit: it makes something new, so it needs the
 * server.
 */

async function requestBranch(
  chatId: string,
  messageId: string,
): Promise<ChatBody | null> {
  try {
    const response = await fetch(
      `/api/chats/${encodeURIComponent(chatId)}/branch`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId }),
      },
    );
    return response.ok ? ((await response.json()) as ChatBody) : null;
  } catch {
    return null;
  }
}

export function useBranchOff(chatId: string | null) {
  const app = useChatApp();
  const t = useTranslations("chat.branch");
  return async (messageId: string) => {
    if (!chatId) {
      return;
    }
    const body = await requestBranch(chatId, messageId);
    if (!body) {
      toast.add({ title: t("failed"), type: "error" });
      return;
    }
    app.sync.putBody(body);
    app.sync.seed([body.chat]);
    // Gone to another chat meanwhile: the branch waits in the list.
    if (window.location.pathname === `/chat/${chatId}`) {
      app.openChat(body.chat.id);
    }
    void app.sync.requestPull("branched");
  };
}

const SWITCH_WAIT_MS = 5000;

/** Every queued edit has reached the server (or it took too long). */
function editsSettled(sync: SyncEngine): Promise<void> {
  return new Promise((resolve) => {
    const settle = () => {
      if (sync.getSnapshot().pending === 0) {
        done();
      }
    };
    const unsubscribe = sync.subscribe(settle);
    const timer = setTimeout(() => done(), SWITCH_WAIT_MS);
    function done() {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    }
    settle();
  });
}

/**
 * Make the original show the answer it was branched off at: another version
 * may have been chosen since. Not while it is answering, which would take
 * the answer being written off its screen.
 */
async function showVersion(
  sync: SyncEngine,
  chatId: string,
  messageId: string,
  running: boolean,
) {
  const holds = (body: ChatBody | null) =>
    body === null || body.messages.some((message) => message.id === messageId);
  if (
    running ||
    holds(await sync.loadBody(chatId, { refresh: sync.isBodyStale(chatId) }))
  ) {
    return;
  }
  sync.mutate({ name: "chat.branch", args: { chatId, messageId } });
  await editsSettled(sync);
  await sync.loadBody(chatId, { refresh: true });
}

/**
 * Where the chat was branched off, with that chat's title as it is now.
 * Null when the chat is gone (or this one is no branch, and then nothing
 * is marked as copied).
 */
export function useBranchOrigin(
  from: BranchedFrom | null | undefined,
): BranchOriginValue | null {
  const app = useChatApp();
  const t = useTranslations("chat.screen");
  const title = useSyncExternalStore(
    app.sync.subscribe,
    () => {
      if (!from) {
        return undefined;
      }
      const row = app.findChat(from.chatId);
      if (row) {
        return row.title;
      }
      // Every chat of the user's is in a synced replica.
      return app.sync.getSnapshot().synced ? undefined : from.title;
    },
    () => from?.title,
  );
  async function open(chatId: string, messageId: string, search: string) {
    const here = window.location.pathname;
    const running =
      app.findChat(chatId)?.running || app.registry.get(chatId)?.busy || false;
    // Offline: the chat opens as it is on this device.
    await showVersion(app.sync, chatId, messageId, running).catch(
      () => undefined,
    );
    if (window.location.pathname === here) {
      app.openChat(chatId, search);
    }
  }
  return from && title !== undefined
    ? {
        chatId: from.chatId,
        messageId: from.messageId,
        title: title ?? t("untitled"),
        onOpen: (search) => void open(from.chatId, from.messageId, search),
      }
    : null;
}

"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { markChatReadAction } from "@/lib/ai/chat/actions";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { ChatRegistry, type ChatSession } from "@/lib/chat-ui/chat-session";
import {
  type ChatListItem,
  type ChatListPage,
  ChatListStore,
  toListItem,
} from "@/lib/chat-ui/list-store";
import { rememberTimeZone } from "@/lib/chat-ui/preferences";

/*
 * The signed-in app's client state, shared by the sidebar and the chat:
 * the open conversations (each with its live stream) and the conversation
 * list, kept current without reloads:
 *
 * - optimistic changes from this tab (new chat, run started, rename, …);
 * - a refetch when a turn ends, then a few more until a new chat's title
 *   arrives;
 * - a refetch when the tab becomes visible or another tab says something
 *   changed (BroadcastChannel), and a poll while the tab is visible: every
 *   3 s while some chat is running (to see it finish), every 30 s otherwise
 *   (to see runs started on other devices).
 *
 * Created per mount (never module state), so a server render never shares
 * it between users.
 */

type Broadcast =
  | { type: "list-changed" }
  | { type: "run-started"; chatId: string };

interface ChatAppValue {
  registry: ChatRegistry;
  list: ChatListStore;
  archived: ChatListStore;
  mock: boolean;
  /** Changes whenever the user asks for a new chat (keys the new-chat view). */
  newChatKey: number;
  startNewChat(): void;
  refreshList(): Promise<void>;
  loadMore(): Promise<void>;
  refreshArchived(): Promise<void>;
  loadMoreArchived(): Promise<void>;
  /** Tell other tabs (and this tab's list) that something changed. */
  broadcast(event: Broadcast): void;
  /** The chat on screen (turn ends there are read, not unread). */
  setViewedChat(chatId: string | null): void;
  markRead(chatId: string): void;
  /** Polite screen reader announcement. */
  announce(text: string): void;
}

const ChatAppContext = createContext<ChatAppValue | null>(null);

export function useChatApp(): ChatAppValue {
  const value = use(ChatAppContext);
  if (!value) {
    throw new Error("useChatApp must be used inside <ChatAppProvider>.");
  }
  return value;
}

const PAGE_SIZE = 30;
const TITLE_RETRIES_MS = [1200, 3000, 6000, 10_000];

async function fetchPage(
  params: Record<string, string>,
): Promise<ChatListPage> {
  const query = new URLSearchParams(params);
  const response = await fetch(`/api/chats?${query}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`list ${response.status}`);
  }
  const page = (await response.json()) as {
    items: Parameters<typeof toListItem>[0][];
    nextCursor: string | null;
  };
  return { items: page.items.map(toListItem), nextCursor: page.nextCursor };
}

interface Machinery {
  registry: ChatRegistry;
  list: ChatListStore;
  archived: ChatListStore;
  viewed: { current: string | null };
  onTurnEnd: {
    current: (session: ChatSession, message: ChatUIMessage) => void;
  };
}

function createMachinery(): Machinery {
  const onTurnEnd: Machinery["onTurnEnd"] = { current: () => undefined };
  return {
    registry: new ChatRegistry({
      onTurnEnd: (session, message) => onTurnEnd.current(session, message),
    }),
    list: new ChatListStore(false),
    archived: new ChatListStore(true),
    viewed: { current: null },
    onTurnEnd,
  };
}

export function ChatAppProvider({
  mock,
  children,
}: {
  mock: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [machinery] = useState(createMachinery);
  const { registry, list, archived, viewed } = machinery;
  const [newChatKey, setNewChatKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [channel, setChannel] = useState<BroadcastChannel | null>(null);
  const snapshot = useSyncExternalStore(
    list.subscribe,
    list.getSnapshot,
    list.getSnapshot,
  );
  const anyRunning = snapshot.items.some((item) => item.running);

  async function refreshList() {
    // Nothing to refresh before the server's first page (and nothing at
    // all in the storyboard, which renders the list from fixtures).
    if (!(list.isReady() && navigator.onLine)) {
      return;
    }
    try {
      const page = await fetchPage({
        limit: String(Math.min(100, Math.max(PAGE_SIZE, list.loadedCount()))),
      });
      list.setFirstPage(page);
      // The chat on screen is read, even if its answer was saved after
      // the last time it was marked.
      const current = viewed.current;
      if (
        current &&
        document.visibilityState === "visible" &&
        list.find(current)?.unread
      ) {
        markRead(current);
      }
    } catch {
      // Offline or signed out: keep what is shown; the next poll retries.
    }
  }

  async function loadMore() {
    const cursor = list.getSnapshot().nextCursor;
    if (!cursor) {
      return;
    }
    list.appendPage(await fetchPage({ limit: String(PAGE_SIZE), cursor }));
  }

  async function refreshArchived() {
    archived.setFirstPage(
      await fetchPage({ limit: String(PAGE_SIZE), archived: "1" }),
      { replaceAll: true },
    );
  }

  async function loadMoreArchived() {
    const cursor = archived.getSnapshot().nextCursor;
    if (cursor) {
      archived.appendPage(
        await fetchPage({ limit: String(PAGE_SIZE), cursor, archived: "1" }),
      );
    }
  }

  function markRead(chatId: string) {
    const item = list.find(chatId);
    if (item && !item.unread) {
      return;
    }
    list.override(chatId, { unread: false });
    markChatReadAction({ chatId })
      .then((result) => (result.ok ? refreshList() : undefined))
      .catch(() => undefined)
      .finally(() => list.clearOverride(chatId, ["unread"]));
  }

  function broadcast(event: Broadcast) {
    channel?.postMessage(event);
  }

  const turnEnded = useEffectEvent(
    (session: ChatSession, _message: ChatUIMessage) => {
      list.clearOverride(session.id, ["running"]);
      list.override(session.id, { running: false });
      const visible = document.visibilityState === "visible";
      if (viewed.current === session.id) {
        if (visible) {
          markRead(session.id);
        } else {
          session.connection.set({ status: "completed-away" });
        }
      }
      // Keep the spinner off until the server agrees the run is over (its
      // last save lands a moment after the stream ends).
      const settle = async (tries: number) => {
        await refreshList();
        if (list.serverItem(session.id)?.running && tries > 0) {
          setTimeout(() => settle(tries - 1), 1000);
        } else {
          list.clearOverride(session.id, ["running", "lastMessageAt"]);
        }
      };
      settle(10);
      broadcast({ type: "list-changed" });
      // A new chat's title is written just after its first answer.
      if (list.find(session.id)?.title === null) {
        for (const delay of TITLE_RETRIES_MS) {
          setTimeout(() => {
            if (list.find(session.id)?.title === null) {
              refreshList();
            }
          }, delay);
        }
      }
    },
  );

  machinery.onTurnEnd.current = (session, message) =>
    turnEnded(session, message);

  const onBroadcast = useEffectEvent((event: Broadcast) => {
    refreshList();
    if (event.type === "run-started") {
      list.override(event.chatId, { running: true });
      setTimeout(() => list.clearOverride(event.chatId, ["running"]), 4000);
    }
  });

  useEffect(() => {
    rememberTimeZone();
    if (typeof BroadcastChannel === "undefined") {
      return;
    }
    const next = new BroadcastChannel("chat-app");
    next.onmessage = (event: MessageEvent<Broadcast>) =>
      onBroadcast(event.data);
    setChannel(next);
    return () => next.close();
  }, []);

  const onVisible = useEffectEvent(() => {
    if (document.visibilityState !== "visible") {
      return;
    }
    refreshList();
    const current = viewed.current;
    if (current) {
      const session = registry.get(current);
      if (session?.connection.get().status === "completed-away") {
        markRead(current);
      }
    }
  });

  useEffect(() => {
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  const poll = useEffectEvent(() => {
    if (document.visibilityState === "visible" && list.isReady()) {
      refreshList();
    }
  });

  useEffect(() => {
    const timer = setInterval(poll, anyRunning ? 3000 : 30_000);
    return () => clearInterval(timer);
  }, [anyRunning]);

  const value: ChatAppValue = {
    registry,
    list,
    archived,
    mock,
    newChatKey,
    startNewChat: () => {
      setNewChatKey((key) => key + 1);
      router.push("/");
    },
    refreshList,
    loadMore,
    refreshArchived,
    loadMoreArchived,
    broadcast,
    setViewedChat: (chatId) => {
      viewed.current = chatId;
    },
    markRead,
    announce: (text) => {
      // Clear first so the same sentence twice is announced twice.
      setAnnouncement("");
      setTimeout(() => setAnnouncement(text), 50);
    },
  };

  return (
    <ChatAppContext value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </ChatAppContext>
  );
}

/** A list item for a chat this tab just started. */
export function newListItem(
  id: string,
  selection: Pick<ChatListItem, "modelId" | "effort">,
): ChatListItem {
  const now = new Date().toISOString();
  return {
    id,
    title: null,
    modelId: selection.modelId,
    effort: selection.effort,
    pinned: false,
    archived: false,
    createdAt: now,
    lastMessageAt: now,
    running: true,
    unread: false,
  };
}

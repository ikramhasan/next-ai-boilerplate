"use client";

import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { useAppRouter } from "@/i18n/use-app-router";
import { markChatReadAction } from "@/lib/ai/chat/actions";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { ChatRegistry, type ChatSession } from "@/lib/chat-ui/chat-session";
import {
  type ChatListItem,
  type ChatListPage,
  ChatListStore,
  toListItem,
} from "@/lib/chat-ui/list-store";
import { PermissionModeStore } from "@/lib/chat-ui/permission-mode-store";
import { rememberTimeZone } from "@/lib/chat-ui/preferences";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";
import { CreditBalanceStore } from "@/lib/credits/balance-store";
import { PlansAvailableContext } from "./plans-available";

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
 * It also keeps the credit balance current (`credits`, shown by the
 * sidebar's credit meter): refetched when a turn ends here or in another
 * tab, once more a few seconds later (a new chat's title is charged just
 * after its answer), and when the tab becomes visible. Never polled.
 *
 * And the permission mode (`permissions`: whether the assistant asks
 * before acting), shared by the composer's picker and the settings page;
 * a change saved in one tab reaches the others over the same channel.
 *
 * Created per mount (never module state), so a server render never shares
 * it between users.
 */

type Broadcast =
  | { type: "list-changed" }
  | { type: "credits-changed" }
  | { type: "run-started"; chatId: string }
  | { type: "permission-mode"; mode: ToolPermissionMode };

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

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
  /** The credit balance every copy of the credit meter shows. */
  credits: CreditBalanceStore;
  /** The permission mode every picker and the settings page show. */
  permissions: PermissionModeStore;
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
/** The title call is charged just after the answer: refetch once more. */
const CREDITS_SETTLE_MS = 3000;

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
  credits: CreditBalanceStore;
  permissions: PermissionModeStore;
  /** Posts to the other tabs once the channel is open. */
  post: { current: (event: Broadcast) => void };
}

function createMachinery(): Machinery {
  const onTurnEnd: Machinery["onTurnEnd"] = { current: () => undefined };
  const post: Machinery["post"] = { current: () => undefined };
  return {
    registry: new ChatRegistry({
      onTurnEnd: (session, message) => onTurnEnd.current(session, message),
    }),
    list: new ChatListStore(false),
    archived: new ChatListStore(true),
    viewed: { current: null },
    onTurnEnd,
    credits: new CreditBalanceStore(),
    permissions: new PermissionModeStore({
      onSaved: (mode) => post.current({ type: "permission-mode", mode }),
    }),
    post,
  };
}

export function ChatAppProvider({
  mock,
  children,
}: {
  mock: boolean;
  children: ReactNode;
}) {
  const router = useAppRouter();
  const [machinery] = useState(createMachinery);
  const { registry, list, archived, viewed, credits, permissions } = machinery;
  const [newChatKey, setNewChatKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [channel, setChannel] = useState<BroadcastChannel | null>(null);
  const snapshot = useSyncExternalStore(
    list.subscribe,
    list.getSnapshot,
    list.getSnapshot,
  );
  const anyRunning = snapshot.items.some((item) => item.running);
  // Said by the credit meter's server render (`seedPlans`).
  const plansAvailable = useSyncExternalStore(
    credits.subscribe,
    credits.plansAvailable,
    () => false,
  );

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
  machinery.post.current = broadcast;

  /** A turn ended somewhere: what it used is charged by now. */
  function creditsChanged() {
    credits.refresh();
    setTimeout(() => credits.refresh(), CREDITS_SETTLE_MS);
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
      // Every way a turn ends (completed, stopped, failed, out of credits)
      // has charged what it used.
      creditsChanged();
      broadcast({ type: "credits-changed" });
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
    if (event.type === "permission-mode") {
      // Shown only: the server reads the saved mode itself.
      if (isMode(event.mode)) {
        permissions.receive(event.mode);
      }
      return;
    }
    if (event.type === "credits-changed") {
      creditsChanged();
      return;
    }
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
    credits.refresh();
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
    credits,
    permissions,
  };

  return (
    <ChatAppContext value={value}>
      <PlansAvailableContext value={plansAvailable}>
        {children}
      </PlansAvailableContext>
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
    sharing: null,
  };
}

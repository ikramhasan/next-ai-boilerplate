"use client";

import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "@/components/ui/toast";
import type { AppHref } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";
import {
  type ChatListItem,
  ChatListView,
  chatIdFromPath,
} from "@/lib/chat-ui/chat-list";
import { ChatRegistry, type ChatSession } from "@/lib/chat-ui/chat-session";
import { PermissionModeStore } from "@/lib/chat-ui/permission-mode-store";
import { rememberTimeZone } from "@/lib/chat-ui/preferences";
import { SessionFactsStore } from "@/lib/chat-ui/session-facts";
import {
  TOOL_PERMISSION_MODES,
  type ToolPermissionMode,
} from "@/lib/connections/types";
import { CreditBalanceStore } from "@/lib/credits/balance-store";
import {
  createSyncEngine,
  type RefusalCode,
  type SyncEngine,
} from "@/lib/sync/client/sync-engine";
import type { ChatBody, SyncChat, SyncMutation } from "@/lib/sync/protocol";
import { CreditOfferContext } from "./credit-offer";

/*
 * The signed-in app's client state, shared by the sidebar and the chat:
 *
 * - The local replica (`sync`, src/lib/sync/client/): the conversation
 *   list and chats' content on this device, kept current by the server's
 *   change feed (other tabs and devices within about a second). Edits go
 *   through `sync.mutate`: shown at once, queued while offline. The list
 *   views (`list`, `archived`) read it.
 * - The open conversations (`registry`), each with its live stream.
 * - Opening a chat (`openChat`): while the chat area is on screen, a
 *   shallow URL change (`history.pushState`) and no server request.
 * - The session facts (`facts`): name, admin, dictation, permission mode.
 * - The credit balance (`credits`): refetched when a turn ends here or
 *   anywhere (`run-ended`), and when the tab becomes visible. Never polled.
 * - The permission mode (`permissions`), shared by the composer's picker
 *   and the settings page; another tab's change arrives over a
 *   BroadcastChannel, like a credit change.
 *
 * Created per mount (never module state), so a server render never shares
 * it between users. The engine starts in an effect, never on the server.
 */

type Broadcast =
  | { type: "credits-changed" }
  | { type: "permission-mode"; mode: ToolPermissionMode };

function isMode(value: unknown): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly unknown[]).includes(value);
}

interface ChatAppValue {
  registry: ChatRegistry;
  sync: SyncEngine;
  /** The sidebar's chats and the archived ones. */
  list: ChatListView;
  archived: ChatListView;
  /** A chat as the list has it (archived included), if known. */
  findChat(chatId: string): SyncChat | undefined;
  facts: SessionFactsStore;
  mock: boolean;
  /** Changes whenever the user asks for a new chat (keys the new-chat view). */
  newChatKey: number;
  startNewChat(): void;
  /** Opens a chat (null: a new chat); `search` like `?m=<messageId>`. */
  openChat(chatId: string | null, search?: string): void;
  /** The chat area is mounted until the returned function is called. */
  registerChatArea(): () => void;
  /** Resolves once local data is in memory (never in the storyboard). */
  syncReady: Promise<void>;
  /** The chat page's server render: its copy of the chat it loaded. */
  receiveSeedBody(body: ChatBody): void;
  /** The hard load opened this chat and its server copy has not come yet. */
  seedPending(chatId: string): boolean;
  /** Listens to server copies as they come; returns the unsubscribe. */
  onSeedBody(listener: (body: ChatBody) => void): () => void;
  /** Tell other tabs something changed (credits, permission mode). */
  broadcast(event: Broadcast): void;
  /** The chat on screen (its answers are read, not unread). */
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

/** The title call is charged just after the answer: refetch once more. */
const CREDITS_SETTLE_MS = 3000;
/** A spinner's end, shown until the server's row agrees. */
const OVERLAY_MS = 20_000;
/** Bodies fetched ahead after the first sync. */
const PREFETCH_RECENT = 8;
const REFRESH_STALE = 5;
const UPGRADE_RETRY_MS = 5000;
/**
 * The hint stream opens this long after the engine starts: the page loads
 * its own data first (a pull right away covers the meantime).
 */
const EVENTS_DELAY_MS = 3000;

function onIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(run, { timeout: 3000 });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, 200);
  return () => clearTimeout(timer);
}

function saveData(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  return connection?.saveData === true;
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A message being written in some composer of this tab. */
function composerHasText(): boolean {
  return [...document.querySelectorAll("textarea")].some(
    (field) => field.value.trim().length > 0,
  );
}

/** The most recent unarchived chats, by their last message. */
function recentChats(chats: readonly SyncChat[], count: number): SyncChat[] {
  return chats
    .filter((chat) => !chat.archived)
    .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1))
    .slice(0, count);
}

interface Watched {
  /** The unread row last marked read (`<id>:<version>`). */
  marked: string | null;
  prefetched: boolean;
  chats: readonly ChatListItem[] | null;
  cancels: Set<() => void>;
}

interface Machinery {
  registry: ChatRegistry;
  sync: SyncEngine;
  list: ChatListView;
  archived: ChatListView;
  facts: SessionFactsStore;
  viewed: { current: string | null };
  onTurnEnd: {
    current: (session: ChatSession, message: ChatUIMessage) => void;
  };
  credits: CreditBalanceStore;
  permissions: PermissionModeStore;
  /** Posts to the other tabs once the channel is open. */
  post: { current: (event: Broadcast) => void };
  ready: Promise<void>;
  resolveReady: () => void;
  /** Mounted chat areas. */
  areas: { count: number };
  /** The chat the hard load opened, until its seed is taken. */
  seed: { chatId: string | null; listeners: Set<(body: ChatBody) => void> };
  /** A strict-mode remount cancels the unmount's stop. */
  stopTimer: { current: ReturnType<typeof setTimeout> | null };
  watched: Watched;
}

function createMachinery(): Machinery {
  const onTurnEnd: Machinery["onTurnEnd"] = { current: () => undefined };
  const post: Machinery["post"] = { current: () => undefined };
  const browser = typeof window !== "undefined";
  // On the server the engine is inert (no storage, channel or locks) and
  // never started.
  const sync = createSyncEngine(
    browser
      ? { eventsDelayMs: EVENTS_DELAY_MS }
      : { storage: null, locks: null, createChannel: () => undefined },
  );
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  return {
    registry: new ChatRegistry({
      onTurnEnd: (session, message) => onTurnEnd.current(session, message),
    }),
    sync,
    list: new ChatListView(sync, false),
    archived: new ChatListView(sync, true),
    facts: new SessionFactsStore(browser ? browserStorage() : null),
    viewed: { current: null },
    onTurnEnd,
    credits: new CreditBalanceStore(),
    permissions: new PermissionModeStore({
      onSaved: (mode) => post.current({ type: "permission-mode", mode }),
    }),
    post,
    ready,
    resolveReady,
    areas: { count: 0 },
    seed: {
      chatId: browser ? chatIdFromPath(window.location.pathname) : null,
      listeners: new Set(),
    },
    stopTimer: { current: null },
    watched: {
      marked: null,
      prefetched: false,
      chats: null,
      cancels: new Set(),
    },
  };
}

/** Runs `run` when the browser is idle (cancelled with the provider). */
function later(watched: Watched, run: () => void) {
  const cancel = onIdle(() => {
    watched.cancels.delete(cancel);
    run();
  });
  watched.cancels.add(cancel);
}

/** The chat on screen is read, even when its answer was saved after it was last marked. */
function markViewedRead(
  machinery: Machinery,
  chats: readonly SyncChat[],
  markRead: (chatId: string) => void,
) {
  const { viewed, watched } = machinery;
  const current = viewed.current;
  if (!current || document.visibilityState !== "visible") {
    return;
  }
  const row = chats.find((chat) => chat.id === current);
  const mark = `${current}:${row?.version}`;
  if (row?.unread && !row.running && watched.marked !== mark) {
    watched.marked = mark;
    markRead(current);
  }
}

/**
 * After every change to the replica: the chat on screen is read; the
 * recent chats' content is fetched ahead once, stale content after pulls,
 * when the browser is idle.
 */
function watchReplica(
  machinery: Machinery,
  markRead: (chatId: string) => void,
) {
  const { sync, watched } = machinery;
  const snapshot = sync.getSnapshot();
  markViewedRead(machinery, snapshot.chats, markRead);
  if (!snapshot.synced) {
    return;
  }
  if (!watched.prefetched) {
    watched.prefetched = true;
    if (!saveData()) {
      later(watched, () => {
        for (const chat of recentChats(snapshot.chats, PREFETCH_RECENT)) {
          sync.prefetchBody(chat.id);
        }
      });
    }
  }
  if (watched.chats !== snapshot.chats) {
    watched.chats = snapshot.chats;
    later(watched, () => void sync.refreshStaleBodies(REFRESH_STALE));
  }
}

const LIST_ACTION_FAILED: Partial<
  Record<
    SyncMutation["name"],
    "renameFailed" | "pinFailed" | "archiveFailed" | "deleteFailed"
  >
> = {
  "chat.rename": "renameFailed",
  "chat.pin": "pinFailed",
  "chat.archive": "archiveFailed",
  "chat.delete": "deleteFailed",
};

export function ChatAppProvider({
  mock,
  startSync = true,
  children,
}: {
  mock: boolean;
  /** False in the storyboard: nothing there talks to the server. */
  startSync?: boolean;
  children: ReactNode;
}) {
  const router = useAppRouter();
  const t = useTranslations("shell.listActions");
  const [machinery] = useState(createMachinery);
  const { registry, sync, viewed, credits, permissions, watched } = machinery;
  const [newChatKey, setNewChatKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [channel, setChannel] = useState<BroadcastChannel | null>(null);
  // Said by the credit meter's server render (`seedOffer`).
  const creditOffer = useSyncExternalStore(
    credits.subscribe,
    credits.creditOffer,
    () => null,
  );

  function findChat(chatId: string): SyncChat | undefined {
    return sync.getSnapshot().chats.find((chat) => chat.id === chatId);
  }

  function markRead(chatId: string) {
    if (findChat(chatId)?.unread) {
      sync.mutate({ name: "chat.read", args: { chatId } });
    }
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

  function openChat(chatId: string | null, search = "") {
    if (chatId === null) {
      setNewChatKey((key) => key + 1);
    }
    const url = chatId ? `/chat/${chatId}${search}` : "/";
    if (machinery.areas.count > 0) {
      // Shallow: the chat area renders it from the replica.
      if (`${window.location.pathname}${window.location.search}` !== url) {
        window.history.pushState(null, "", url);
      }
    } else {
      // The page's server render brings this chat's copy: wait for it.
      machinery.seed.chatId = chatId;
      router.push(url as AppHref);
    }
  }

  const watch = useEffectEvent(() =>
    watchReplica(machinery, (chatId) => markRead(chatId)),
  );

  const turnEnded = useEffectEvent(
    (session: ChatSession, _message: ChatUIMessage) => {
      // The spinner goes now; the server's row follows with its last save.
      sync.overlay(session.id, { running: false }, "not-running", OVERLAY_MS);
      void sync.requestPull("turn-ended");
      if (
        viewed.current === session.id &&
        document.visibilityState !== "visible"
      ) {
        session.connection.set({ status: "completed-away" });
      }
      // Every way a turn ends (completed, stopped, failed, out of credits)
      // has charged what it used.
      creditsChanged();
      broadcast({ type: "credits-changed" });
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

  const onUnauthorized = useEffectEvent(() => {
    sync.stop();
    const back = returnPathFrom(
      `${window.location.pathname}${window.location.search}`,
    );
    window.location.replace(withReturnPath(SIGN_IN_PATH, back));
  });

  const onUpgrade = useEffectEvent(() => {
    // Reload for the new version, but never over an answer being written
    // or a message being typed.
    const attempt = () => {
      if (registry.anyBusy() || composerHasText()) {
        setTimeout(attempt, UPGRADE_RETRY_MS);
      } else {
        window.location.reload();
      }
    };
    attempt();
  });

  const onRefused = useEffectEvent(
    (mutation: SyncMutation, _code: RefusalCode) => {
      const key = LIST_ACTION_FAILED[mutation.name];
      if (key) {
        toast.add({ title: t(key), type: "error" });
      }
    },
  );

  const onRunEnded = useEffectEvent(() => creditsChanged());

  useEffect(() => {
    if (!startSync) {
      return;
    }
    if (machinery.stopTimer.current) {
      clearTimeout(machinery.stopTimer.current);
      machinery.stopTimer.current = null;
    }
    void sync.start().then(machinery.resolveReady);
    const offline = () => void sync.requestPull("offline");
    window.addEventListener("offline", offline);
    const cleanups = [
      sync.on("unauthorized", () => onUnauthorized()),
      sync.on("upgrade-required", () => onUpgrade()),
      sync.on("refused", (mutation, code) => onRefused(mutation, code)),
      sync.on("run-ended", () => onRunEnded()),
      sync.subscribe(() => watch()),
    ];
    return () => {
      window.removeEventListener("offline", offline);
      for (const cleanup of cleanups) {
        cleanup();
      }
      for (const cancel of watched.cancels) {
        cancel();
      }
      watched.cancels.clear();
      // Deferred: a strict-mode remount runs the effect again at once.
      machinery.stopTimer.current = setTimeout(() => sync.stop(), 0);
    };
  }, [machinery, startSync, sync, watched]);

  const value: ChatAppValue = {
    registry,
    sync,
    list: machinery.list,
    archived: machinery.archived,
    findChat,
    facts: machinery.facts,
    mock,
    newChatKey,
    startNewChat: () => openChat(null),
    openChat,
    registerChatArea: () => {
      machinery.areas.count += 1;
      return () => {
        machinery.areas.count -= 1;
      };
    },
    syncReady: machinery.ready,
    receiveSeedBody: (body) => {
      sync.putBody(body);
      if (machinery.seed.chatId === body.chat.id) {
        machinery.seed.chatId = null;
      }
      for (const listener of machinery.seed.listeners) {
        listener(body);
      }
    },
    seedPending: (chatId) => machinery.seed.chatId === chatId,
    onSeedBody: (listener) => {
      machinery.seed.listeners.add(listener);
      return () => {
        machinery.seed.listeners.delete(listener);
      };
    },
    broadcast,
    setViewedChat: (chatId) => {
      viewed.current = chatId;
      if (chatId) {
        watch();
      }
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
      <CreditOfferContext value={creditOffer}>{children}</CreditOfferContext>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </ChatAppContext>
  );
}

/** A list row for a chat this tab just started (not on the server yet). */
export function newListItem(
  id: string,
  selection: Pick<ChatListItem, "modelId" | "effort">,
): SyncChat {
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
    version: 0,
    contentVersion: 0,
  };
}

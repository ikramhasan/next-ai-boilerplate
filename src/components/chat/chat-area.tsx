"use client";

import { usePathname } from "next/navigation";
import {
  type AbstractIntlMessages,
  NextIntlClientProvider,
  useLocale,
  useTranslations,
} from "next-intl";
import {
  Activity,
  memo,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DEFAULT_MODEL_ID, MODELS, storedModelId } from "@/lib/ai/models";
import { chatIdFromPath } from "@/lib/chat-ui/chat-list";
import { type ChatBodySeed, wholeOfSeed } from "@/lib/chat-ui/chat-seed";
import {
  dropChat,
  type KeepContext,
  type KeptScreen,
  type KeptScreens,
  NO_SCREENS,
  type ScreenTarget,
  showScreen,
  startScreen,
  trimScreens,
  visibleScreen,
} from "@/lib/chat-ui/kept-screens";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import { readModelChoiceCookie } from "@/lib/chat-ui/preferences";
import { FACTS_NOT_READY, type FactsView } from "@/lib/chat-ui/session-facts";
import type { ChatBody } from "@/lib/sync/protocol";
import { useChatApp, useNewChatKey } from "./chat-app-provider";
import { ChatNotFound } from "./chat-not-found";
import { ChatPageSkeleton } from "./chat-page-skeleton";
import { ChatScreen } from "./chat-screen";
import { NewChatScreen, ScreenStartedContext } from "./new-chat-screen";
import { ScreenWeightContext } from "./screen-weight";

/*
 * The chat pages' one client area (`/` and `/chat/<id>` both render it).
 * What it shows comes from the URL (`usePathname`), not from the route's
 * params: opening another chat is a shallow URL change (`openChat`), so
 * the page never re-renders on the server for it.
 *
 * Screens:
 *
 * - The page's own screen comes from its server render (`server`): the
 *   conversation, or the new chat, as HTML before any script runs, which
 *   also puts the chat into the replica (`ServerChatScreen`). It is used
 *   once, by the screen the page loaded on, and never swapped for a local
 *   copy: a screen never changes where it came from, so it never remounts.
 * - Every chat opened afterwards renders here from the local replica: its
 *   content in memory at once, else IndexedDB, else the network, behind
 *   the page's skeleton. A new chat renders from the session facts and the
 *   model cookie; its first message turns the URL into `/chat/<id>` and
 *   the screen stays (it is that chat's screen from then on).
 * - The last few screens stay mounted, hidden (`<Activity>`): returning to
 *   one is a visibility flip with its scroll position, draft and live
 *   answer as left. Hidden screens run no effects (no subscriptions,
 *   timers, read marks or title), and re-render only when shown again.
 *   Bounded by `KEEP_LIMITS` (`kept-screens.ts`).
 * - Admins: client screens only after the server's facts and the admin
 *   text arrived; the server screen brings its own (`AdminMessagesProvider`
 *   in the page).
 */

/**
 * Kept screens: how many, and how many mounted messages the hidden ones
 * hold in all. A screen mounts only its message window
 * (`message-window.ts`, about ten messages unless the reader scrolled up),
 * and hidden DOM costs by what is mounted (measured: ~0.03 ms of style
 * work per hidden message on each later switch, and ~75 kB; after a walk
 * through ten chats, four kept screens hold ~7 MB more heap than one open
 * chat, perf/results/w1-window.md). A chat scrolled far up, heavier than
 * the limit on its own, is dropped once hidden.
 */
const KEEP_LIMITS = { maxScreens: 4, maxHiddenWeight: 600 };
/** Runs `run` once the browser is idle; returns the cancel. */
function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(run, { timeout: 2000 });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, 300);
  return () => clearTimeout(timer);
}

const NO_BRANCHES = {};
const noSubscribe = () => () => undefined;

type ReadyFacts = Extract<FactsView, { ready: true }>;

/** What a screen shows of the viewer (from the facts, or the server render). */
interface Viewer {
  showUsage: boolean;
  dictation: boolean;
  permissionMode: PermissionModeSeed | null;
}

type Load =
  | { status: "loading" }
  | { status: "ready"; body: ChatBody }
  /** The server render's end of the chat; the whole follows (`useWhole`). */
  | { status: "seed"; seed: ChatBodySeed }
  | { status: "missing" }
  | { status: "offline" };

function OfflineUnavailable({ mock }: { mock: boolean }) {
  const t = useTranslations("chat.screen");
  return (
    <div className="relative">
      <ChatPageSkeleton mock={mock} />
      <p className="absolute inset-x-0 top-1/2 text-center text-sm text-muted-foreground">
        {t("offlineUnavailable")}
      </p>
    </div>
  );
}

/**
 * The newer of two copies of a chat (by content version). The whole chat
 * replaces its seed at the same version: it is the same content, and more.
 */
function newer(current: Load, body: ChatBody): Load {
  if (
    (current.status === "ready" &&
      (current.body === body ||
        current.body.chat.contentVersion >= body.chat.contentVersion)) ||
    (current.status === "seed" &&
      current.seed.chat.contentVersion > body.chat.contentVersion)
  ) {
    return current;
  }
  return { status: "ready", body };
}

/** What a screen shows of its load: a body, or a seed's end (`partial`). */
function contentOf(load: Load) {
  if (load.status === "ready") {
    const { body } = load;
    return { ...body, partial: false };
  }
  if (load.status === "seed") {
    const { seed } = load;
    return {
      chat: seed.chat,
      messages: seed.tail,
      activeRunId: seed.activeRunId,
      branches: seed.branches,
      feedback: seed.feedback,
      branchedFrom: seed.branchedFrom,
      partial: true,
    };
  }
  return null;
}

/** Delay before the whole chat is asked for again after a failure. */
function retryDelayMs(failures: number): number {
  return Math.min(2000 * 2 ** (failures - 1), 60_000);
}

/**
 * A screen opened from the server's seed (the chat's end, `chat-seed.ts`)
 * gets the whole chat once the browser is idle after hydration, or at once
 * when the reader asks for what comes before (`now`): the device's copy
 * when it is as new as the list row and the seed, else the network. A
 * failure keeps the seed on screen and tries again (backing off, and when
 * the browser comes back online). The seed itself is never kept as the
 * chat's body (`putBody` takes whole bodies only).
 */
function useWhole(
  chatId: string,
  load: Load,
  setLoad: (update: (current: Load) => Load) => void,
) {
  const app = useChatApp();
  const { sync } = app;
  const seedVersion =
    load.status === "seed" ? load.seed.chat.contentVersion : null;
  // Failures in a row: each schedules the next try, later each time.
  const [failures, setFailures] = useState(0);
  const [track] = useState(() => ({ inFlight: false }));

  const fetchWhole = useEffectEvent(async (): Promise<boolean> => {
    if (seedVersion === null) {
      return true;
    }
    if (track.inFlight) {
      return true;
    }
    track.inFlight = true;
    try {
      await app.syncReady;
      const needed = Math.max(
        seedVersion,
        app.findChat(chatId)?.contentVersion ?? 0,
      );
      const local = await sync.loadLocalBody(chatId).catch(() => undefined);
      const body =
        local && local.chat.contentVersion >= needed
          ? local
          : await sync.loadBody(chatId, { refresh: true });
      if (body && body.chat.contentVersion < seedVersion) {
        // Older than what is on screen (a replica behind the server).
        return false;
      }
      setLoad((current) =>
        body ? newer(current, body) : { status: "missing" },
      );
      return true;
    } catch {
      return false;
    } finally {
      track.inFlight = false;
    }
  });

  const failed = useEffectEvent(() => {
    setFailures((current) => current + 1);
  });

  const waiting = seedVersion !== null;
  useEffect(() => {
    if (!waiting) {
      return;
    }
    let cancelled = false;
    const run = () => {
      void fetchWhole().then((done) => {
        if (!(done || cancelled)) {
          failed();
        }
      });
    };
    if (failures === 0) {
      const cancelIdle = whenIdle(run);
      return () => {
        cancelled = true;
        cancelIdle();
      };
    }
    const timer = setTimeout(run, retryDelayMs(failures));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [waiting, failures]);

  // Back online: at once, not after the backoff.
  const online = useEffectEvent(() => {
    if (waiting && failures > 0) {
      setFailures(0);
    }
  });
  useEffect(() => {
    const listener = () => online();
    window.addEventListener("online", listener);
    return () => window.removeEventListener("online", listener);
  }, []);

  /** The reader wants what comes before the seed: now, not when idle. */
  return () => {
    void fetchWhole().then((done) => {
      if (!done) {
        failed();
      }
    });
  };
}

function OpenChat({
  chatId,
  seed,
  viewer,
}: {
  chatId: string;
  /** The server render's copy (the page's own screen): the chat's end. */
  seed?: ChatBodySeed;
  viewer: Viewer;
}) {
  const app = useChatApp();
  const { sync } = app;
  // A seed that holds the whole chat is a body like any other.
  const [initial] = useState(() => (seed ? wholeOfSeed(seed) : null));
  const [load, setLoad] = useState<Load>(() => {
    // The server's copy first: hydration renders what the server did.
    if (seed && !initial) {
      return { status: "seed", seed };
    }
    const body = initial ?? sync.peekBody(chatId);
    return body ? { status: "ready", body } : { status: "loading" };
  });
  // A chat this tab is answering in but has no copy of yet (sent moments
  // ago): its live session shows until the copy comes.
  const [session] = useState(() => app.registry.get(chatId));
  const [sessionMessages] = useState(() => session?.chat.messages ?? []);
  const seeded = useRef(false);
  const row = useSyncExternalStore(
    sync.subscribe,
    () => app.findChat(chatId),
    () => undefined,
  );

  const adopt = useEffectEvent((body: ChatBody | null) => {
    setLoad((current) => (body ? newer(current, body) : { status: "missing" }));
  });

  const fetchFresh = useEffectEvent(async () => {
    try {
      adopt(await sync.loadBody(chatId));
    } catch {
      // Offline (or the server failed) with nothing here.
      setLoad((current) =>
        current.status === "loading" ? { status: "offline" } : current,
      );
    }
  });

  // On mount and every time the screen shows again (a hidden screen runs
  // no effects): the server's copy goes into the replica once; a newer
  // copy in memory replaces the one on screen (it changed while hidden);
  // with none here, IndexedDB, then the network.
  const show = useEffectEvent(async (alive: () => boolean) => {
    if (initial && !seeded.current) {
      seeded.current = true;
      sync.putBody(initial);
    }
    if (load.status === "seed") {
      // The whole chat follows when the browser is idle (`useWhole`).
      return;
    }
    const kept = sync.peekBody(chatId);
    if (kept) {
      adopt(kept);
    }
    if (load.status === "ready" || kept) {
      return;
    }
    await app.syncReady;
    const local = await sync.loadLocalBody(chatId);
    if (!alive()) {
      return;
    }
    if (local) {
      adopt(local);
      return;
    }
    await fetchFresh();
  });

  useEffect(() => {
    let alive = true;
    void show(() => alive);
    return () => {
      alive = false;
    };
  }, []);

  const needEarlier = useWhole(chatId, load, setLoad);

  const onDeleted = useEffectEvent((id: string) => {
    if (id === chatId) {
      setLoad({ status: "missing" });
    }
  });
  useEffect(() => sync.on("chat-deleted", (id) => onDeleted(id)), [sync]);

  // Nothing here and offline: try again when the browser is back.
  const retry = useEffectEvent(() => {
    if (load.status === "offline") {
      setLoad({ status: "loading" });
      void fetchFresh();
    }
  });
  useEffect(() => {
    const online = () => retry();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);

  if (load.status === "missing") {
    return <ChatNotFound />;
  }
  if (load.status === "offline" && !session) {
    return <OfflineUnavailable mock={app.mock} />;
  }
  const content = contentOf(load);
  if (!(content || session)) {
    return <ChatPageSkeleton mock={app.mock} />;
  }
  // The list's row is newer for what it shows (a rename since the copy).
  const summary = row ?? content?.chat;
  return (
    <ChatScreen
      chatId={chatId}
      initialMessages={content ? content.messages : sessionMessages}
      partial={content?.partial ?? false}
      onNeedEarlier={content?.partial ? needEarlier : undefined}
      activeRunId={content?.activeRunId ?? null}
      // The device's copy can name a model retired since it was stored.
      model={storedModelId(summary?.modelId ?? session?.model)}
      effort={
        summary?.effort ??
        session?.effort ??
        MODELS[DEFAULT_MODEL_ID].defaultEffort
      }
      title={summary?.title ?? null}
      unread={summary?.unread ?? false}
      branches={content?.branches ?? NO_BRANCHES}
      branchedFrom={content?.branchedFrom}
      showUsage={viewer.showUsage}
      dictation={viewer.dictation}
      initialFeedback={content?.feedback}
      permissionMode={viewer.permissionMode}
    />
  );
}

/**
 * The chat page's own conversation, rendered on the server with the chat
 * as it is there (`page.tsx`). The page sends only the window the list
 * opens with (`chat-seed.ts`), the same on the server and in the browser,
 * so the HTML hydrates as it is; the whole chat follows (`useWhole`) and
 * joins above it. A seed that is the whole chat goes into the replica.
 * Admin text, for an admin, comes from the page around it.
 */
export function ServerChatScreen({
  seed,
  showUsage,
  dictation,
  permissionMode,
}: {
  seed: ChatBodySeed;
  showUsage: boolean;
  dictation: boolean;
  permissionMode: PermissionModeSeed;
}) {
  return (
    <OpenChat
      chatId={seed.chat.id}
      seed={seed}
      viewer={{ showUsage, dictation, permissionMode }}
    />
  );
}

function WithAdminText({
  facts,
  children,
}: {
  facts: ReadyFacts;
  children: ReactNode;
}) {
  const locale = useLocale();
  if (!facts.adminMessages) {
    return children;
  }
  // An admin sees usage figures: their labels are admin text, which only
  // the server sends, and only to admins (`SessionFactsSlot`).
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={facts.adminMessages as AbstractIntlMessages}
      timeZone="UTC"
    >
      {children}
    </NextIntlClientProvider>
  );
}

/** One screen rendered here from the facts (not the server's). */
function ClientScreen({
  screen,
  facts,
  choice,
}: {
  screen: KeptScreen;
  facts: FactsView;
  choice: ReturnType<typeof readModelChoiceCookie> | null;
}) {
  const app = useChatApp();
  const isNew = screen.newKey !== null;
  if (!facts.ready || (isNew && !choice)) {
    return <ChatPageSkeleton mock={app.mock} title={!isNew} />;
  }
  const viewer: Viewer = {
    showUsage: facts.isAdmin,
    dictation: facts.dictation,
    permissionMode: facts.permission,
  };
  // A new chat's screen stays one after its first message (no remount).
  const content =
    isNew && choice ? (
      <NewChatScreen
        model={choice.model}
        effort={choice.effort}
        userName={facts.firstName || undefined}
        showUsage={viewer.showUsage}
        dictation={viewer.dictation}
        permissionMode={viewer.permissionMode}
      />
    ) : (
      screen.chatId && <OpenChat chatId={screen.chatId} viewer={viewer} />
    );
  return <WithAdminText facts={facts}>{content}</WithAdminText>;
}

/**
 * A kept screen. Memoised: a switch re-renders the area, and a hidden
 * screen must not render again for it (a hidden 200-message chat would
 * cost a render on every switch). Its own updates wait until it shows.
 */
const KeptScreenView = memo(function KeptScreenView({
  screen,
  visible,
  server,
  facts,
  choice,
  onStarted,
}: {
  screen: KeptScreen;
  visible: boolean;
  server: ReactNode;
  facts: FactsView;
  choice: ReturnType<typeof readModelChoiceCookie> | null;
  onStarted: (key: string, chatId: string) => void;
}) {
  return (
    <Activity mode={visible ? "visible" : "hidden"}>
      <ScreenStartedContext value={(chatId) => onStarted(screen.key, chatId)}>
        {screen.server ? (
          server
        ) : (
          <ClientScreen screen={screen} facts={facts} choice={choice} />
        )}
      </ScreenStartedContext>
    </Activity>
  );
});

function targetOf(routeId: string | null, newChatKey: number): ScreenTarget {
  return routeId ? { chatId: routeId } : { newKey: newChatKey };
}

export function ChatArea({
  titles,
  server,
  serverKind,
}: {
  /** The document title of each page, as its server render sets it. */
  titles: { newChat: string; chat: string };
  /** The page's own screen, rendered on the server for this request. */
  server: ReactNode;
  /** What `server` shows: the URL's chat, or a new chat. */
  serverKind: "chat" | "new";
}) {
  const app = useChatApp();
  const pathname = usePathname();
  const routeId = chatIdFromPath(pathname);
  const facts = useSyncExternalStore(
    app.facts.subscribe,
    app.facts.getSnapshot,
    () => FACTS_NOT_READY,
  );
  const choice = useSyncExternalStore(
    noSubscribe,
    readModelChoiceCookie,
    () => null,
  );
  // What each chat's screen has mounted (its list reports it).
  const [mounted] = useState(() => new Map<string, number>());
  const keep: KeepContext = {
    limits: KEEP_LIMITS,
    busy: (chatId) => app.registry.get(chatId)?.busy ?? false,
    weight: (chatId) =>
      mounted.get(chatId) ??
      app.registry.get(chatId)?.chat.messages.length ??
      app.sync.peekBody(chatId)?.messages.length ??
      0,
  };
  const newChatKey = useNewChatKey();
  const target = targetOf(routeId, newChatKey);
  // The screen the page loaded on is the server's.
  const [kept, setKept] = useState<KeptScreens>(() =>
    showScreen(NO_SCREENS, target, {
      server: serverKind === ("chatId" in target ? "chat" : "new"),
    }),
  );
  // A "New chat" changes the key a moment before the URL: the started
  // chat's screen stays until the URL says otherwise (its id wins).
  const shown = showScreen(kept, target, { server: false });
  if (shown !== kept) {
    setKept(shown);
  }
  const visible = visibleScreen(shown);

  // What no longer fits goes once the browser is idle: unmounting a big
  // chat is as slow as rendering it, and must not delay the next screen.
  const trim = useEffectEvent(() => {
    setKept((current) => trimScreens(current, keep));
  });
  const visibleKey = visible?.key;
  useEffect(() => {
    if (visibleKey === undefined) {
      return;
    }
    return whenIdle(() => trim());
  }, [visibleKey]);

  const register = useEffectEvent(() => app.registerChatArea());
  useEffect(() => register(), []);

  const onDeleted = useEffectEvent((chatId: string) => {
    setKept((current) => dropChat(current, chatId));
  });
  useEffect(
    () => app.sync.on("chat-deleted", (chatId) => onDeleted(chatId)),
    [app.sync],
  );

  const isNewChat = routeId === null;
  useEffect(() => {
    document.title = isNewChat ? titles.newChat : titles.chat;
  }, [isNewChat, titles.newChat, titles.chat]);

  const onStarted = (key: string, chatId: string) => {
    setKept((current) => startScreen(current, key, chatId));
  };

  const [reportWeight] = useState(
    () => (chatId: string, count: number) => mounted.set(chatId, count),
  );

  return (
    <ScreenWeightContext value={reportWeight}>
      {shown.screens.map((screen) => (
        <KeptScreenView
          key={screen.key}
          screen={screen}
          visible={screen === visible}
          server={server}
          facts={facts}
          choice={choice}
          onStarted={onStarted}
        />
      ))}
    </ScreenWeightContext>
  );
}

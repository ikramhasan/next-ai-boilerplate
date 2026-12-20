"use client";

import { usePathname } from "next/navigation";
import {
  type AbstractIntlMessages,
  NextIntlClientProvider,
  useLocale,
  useTranslations,
} from "next-intl";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { DEFAULT_MODEL_ID, MODELS } from "@/lib/ai/models";
import { chatIdFromPath } from "@/lib/chat-ui/chat-list";
import { readModelChoiceCookie } from "@/lib/chat-ui/preferences";
import { FACTS_NOT_READY, type FactsView } from "@/lib/chat-ui/session-facts";
import type { ChatBody } from "@/lib/sync/protocol";
import { useChatApp } from "./chat-app-provider";
import { ChatNotFound } from "./chat-not-found";
import { ChatPageSkeleton } from "./chat-page-skeleton";
import { ChatScreen } from "./chat-screen";
import { NewChatScreen } from "./new-chat-screen";

/*
 * The chat pages' one client area (`/` and `/chat/<id>` both render it).
 * What it shows comes from the URL (`usePathname`), not from the route's
 * params: opening another chat is a shallow URL change (`openChat`), so
 * the page never re-renders on the server for it.
 *
 * - A chat renders from the local replica: its content in memory at once,
 *   else from IndexedDB, else (or for a hard load, after the server
 *   render's copy) from the network, behind the page's skeleton. The
 *   screen keeps it current from there (`ChatScreen`).
 * - A new chat renders from the session facts (their copy on this device
 *   when there is one) and the model cookie; its first message turns the
 *   URL into `/chat/<id>` without remounting it mid-answer.
 * - Admins: only after the server's facts and the admin text arrived.
 */

/** How long a hard load waits for its server render's copy of the chat. */
const SEED_WAIT_MS = 10_000;
const NO_BRANCHES = {};
const noSubscribe = () => () => undefined;

type ReadyFacts = Extract<FactsView, { ready: true }>;

type Load =
  | { status: "loading" }
  | { status: "ready"; body: ChatBody }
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

/** The newer of two copies of a chat (by content version). */
function newer(current: Load, body: ChatBody): Load {
  if (
    current.status === "ready" &&
    current.body.chat.contentVersion > body.chat.contentVersion
  ) {
    return current;
  }
  return { status: "ready", body };
}

function OpenChat({ chatId, facts }: { chatId: string; facts: ReadyFacts }) {
  const app = useChatApp();
  const { sync } = app;
  const [load, setLoad] = useState<Load>(() => {
    const body = sync.peekBody(chatId);
    return body ? { status: "ready", body } : { status: "loading" };
  });
  // A chat this tab is answering in but has no copy of yet (sent moments
  // ago): its live session shows until the copy comes.
  const [session] = useState(() => app.registry.get(chatId));
  const [sessionMessages] = useState(() => session?.chat.messages ?? []);
  const row = useSyncExternalStore(
    sync.subscribe,
    () => app.findChat(chatId),
    () => undefined,
  );

  const adopt = useEffectEvent((body: ChatBody | null) => {
    setLoad((current) => (body ? newer(current, body) : { status: "missing" }));
  });

  const fetchFresh = useEffectEvent(async (refresh: boolean) => {
    try {
      adopt(await sync.loadBody(chatId, { refresh }));
    } catch {
      // Offline (or the server failed) with nothing here.
      setLoad((current) =>
        current.status === "loading" ? { status: "offline" } : current,
      );
    }
  });

  // First: memory, IndexedDB, the server render's copy, then the network.
  const start = useEffectEvent(async (alive: () => boolean) => {
    if (load.status === "ready") {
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
    if (app.seedPending(chatId)) {
      setTimeout(() => {
        if (alive() && !sync.peekBody(chatId)) {
          void fetchFresh(false);
        }
      }, SEED_WAIT_MS);
      return;
    }
    await fetchFresh(false);
  });

  useEffect(() => {
    let alive = true;
    void start(() => alive);
    return () => {
      alive = false;
    };
  }, []);

  const onSeed = useEffectEvent((body: ChatBody) => {
    if (body.chat.id === chatId) {
      adopt(body);
    }
  });
  useEffect(() => app.onSeedBody((body) => onSeed(body)), [app.onSeedBody]);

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
      void fetchFresh(false);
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
  const body = load.status === "ready" ? load.body : null;
  if (!(body || session)) {
    return <ChatPageSkeleton mock={app.mock} />;
  }
  // The list's row is newer for what it shows (a rename since the copy).
  const summary = row ?? body?.chat;
  return (
    <ChatScreen
      chatId={chatId}
      initialMessages={body ? body.messages : sessionMessages}
      activeRunId={body?.activeRunId ?? null}
      model={summary?.modelId ?? session?.model ?? DEFAULT_MODEL_ID}
      effort={
        summary?.effort ??
        session?.effort ??
        MODELS[DEFAULT_MODEL_ID].defaultEffort
      }
      title={summary?.title ?? null}
      unread={summary?.unread ?? false}
      branches={body?.branches ?? NO_BRANCHES}
      showUsage={facts.isAdmin}
      dictation={facts.dictation}
      initialFeedback={body?.feedback}
      permissionMode={facts.permission}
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

export function ChatArea({
  titles,
}: {
  /** The document title of each page, as its server render sets it. */
  titles: { newChat: string; chat: string };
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
  // The chat a new-chat screen started: it stays mounted as the URL
  // becomes /chat/<id>, until another chat or a new one is opened.
  const [born, setBorn] = useState<{ key: number; id: string } | null>(null);
  // (A "New chat" changes the key a moment before the URL: the screen
  // stays until the URL says otherwise.)
  const keepBorn =
    born !== null &&
    (routeId === born.id || (routeId === null && born.key === app.newChatKey));
  if (born && !keepBorn) {
    setBorn(null);
  }
  const showNew = routeId === null || keepBorn;

  const register = useEffectEvent(() => app.registerChatArea());
  useEffect(() => register(), []);

  useEffect(() => {
    document.title = showNew ? titles.newChat : titles.chat;
  }, [showNew, titles.newChat, titles.chat]);

  if (!facts.ready || (showNew && !choice)) {
    return <ChatPageSkeleton mock={app.mock} title={!showNew} />;
  }
  const newChatKey = keepBorn && born ? born.key : app.newChatKey;
  const content =
    showNew && choice ? (
      <NewChatScreen
        key={`new-${newChatKey}`}
        model={choice.model}
        effort={choice.effort}
        userName={facts.firstName || undefined}
        showUsage={facts.isAdmin}
        dictation={facts.dictation}
        permissionMode={facts.permission}
        onStarted={(id) => setBorn({ key: newChatKey, id })}
      />
    ) : (
      routeId && <OpenChat key={routeId} chatId={routeId} facts={facts} />
    );
  return <WithAdminText facts={facts}>{content}</WithAdminText>;
}

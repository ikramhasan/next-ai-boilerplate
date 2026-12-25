"use client";

import { Chat, useChat } from "@ai-sdk/react";
import type { FileUIPart } from "ai";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import type { RunData } from "@/components/ui/run-inspector";
import { useLastShown } from "@/hooks/use-last-shown";
import {
  type ChatUIMessage,
  cutShortOf,
  isFullUsage,
} from "@/lib/ai/chat/types";
import { type Effort, MODELS, type ModelId } from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import {
  adoption,
  type ChatSession,
  type ConnectionState,
} from "@/lib/chat-ui/chat-session";
import type { BranchedFrom, ChatSnapshot } from "@/lib/chat-ui/chat-snapshot";
import { parseRequestError, type RequestErrorInfo } from "@/lib/chat-ui/errors";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";
import { sentPaste } from "@/lib/chat-ui/pasted-text";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import { rememberModelChoice } from "@/lib/chat-ui/preferences";
import { formatReplies } from "@/lib/chat-ui/reply-format";
import type { UploadedAttachment } from "@/lib/chat-ui/uploads";
import { dictationClient } from "@/lib/dictation/client";
import { type ChatFeedback, isRatableStatus } from "@/lib/feedback/types";
import type { SyncMutation } from "@/lib/sync/protocol";
import { newListItem, useChatApp } from "./chat-app-provider";
import { useChatTrayState } from "./chat-tray";
import {
  Composer,
  type ComposerContext,
  type ComposerDictation,
  type QueuedPrompt,
} from "./composer";
import { CONTENT_WIDTH } from "./content-width";
import {
  FileDropArea,
  MessageList,
  MockBanner,
  NewChatWelcome,
} from "./conversation";
import { FeedbackDialog } from "./feedback-dialog";
import { type ReasoningTimes, ReasoningTimesProvider } from "./message-parts";
import { ReplyDockSlot } from "./reply-editor";
import { ScreenWeightContext } from "./screen-weight";
import { useBranchOff, useBranchOrigin } from "./use-branch-off";
import { useChatShortcuts } from "./use-chat-shortcuts";
import { useCompactNow } from "./use-compact-now";
import { clearDraft, useDraft } from "./use-draft";
import { useDraftAttachments } from "./use-draft-attachments";
import { useMessageFeedback } from "./use-message-feedback";
import { usePermissionMode } from "./use-permission-mode";
import { useReplies } from "./use-replies";

/*
 * A conversation wired to the durable backend. The chat area hands it the
 * chat's content from the local replica (`ChatArea`); from there:
 *
 * - The chat's session (AI SDK `Chat` + run id + connection) comes from the
 *   tab's registry, so it outlives this component: leave a chat mid-answer
 *   and come back, and it is still streaming.
 * - A new chat gets its id when the first message is sent; the URL becomes
 *   /chat/<id> with `history.replaceState` (no navigation, no flash) once
 *   the server has saved the chat, which it does just after starting the
 *   run: its answer streaming is the signal. A reload before that lands on
 *   a new chat, not on "chat not found".
 * - On load, and whenever a newer copy arrives (the chat area refetches
 *   it when the replica says the content changed: a branch switch, a run
 *   started in another tab or device), it is adopted and an active run is
 *   resumed. A run that finished while away just shows.
 * - Once the server has a message this tab sent, the replica keeps a copy
 *   with it, so a reload mid-answer shows the question at once.
 * - Offline (the replica cannot reach the server) and not answering, the
 *   composer keeps the text but cannot send.
 * - Stop calls the stop route; the partial answer arrives as "stopped".
 */

export interface ChatScreenProps {
  /** Null for a new chat. */
  chatId: string | null;
  initialMessages: ChatUIMessage[];
  /**
   * `initialMessages` are the conversation's end only (a hard load sends
   * the window, `chat-seed.ts`); the whole arrives as new props.
   */
  partial?: boolean;
  /** Partial, and the reader wants what comes before: fetch it now. */
  onNeedEarlier?: () => void;
  activeRunId: string | null;
  model: ModelId;
  effort: Effort;
  title: string | null;
  unread: boolean;
  /** Sibling versions of messages that have them. */
  branches: ChatSnapshot["branches"];
  /** The chat this one was branched off from, if any. */
  branchedFrom?: BranchedFrom | null;
  userName?: string;
  /**
   * The viewer is an admin: offer the run inspector. (Usage figures come
   * only to admins from the server; nothing to hide here.)
   */
  showUsage: boolean;
  /**
   * The server offers speech to text (`isDictationEnabled()`): a microphone,
   * and audio and video files as attachments.
   */
  dictation?: boolean;
  /** The user's ratings of this chat's answers (none for a new chat). */
  initialFeedback?: ChatFeedback;
  /**
   * The account's permission mode as this render read it (null: not read;
   * the picker waits for the shared store).
   */
  permissionMode: PermissionModeSeed | null;
  /** A new chat got its id (its first message is being sent). */
  onStarted?: (chatId: string) => void;
}

const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";
/** A sent message's spinner, until the server's row agrees (at most). */
const RUN_OVERLAY_MS = 20_000;
/** A dictation is charged as it ends; look again once it has settled. */
const DICTATION_CREDITS_SETTLE_MS = 3000;
const CONNECTED: ConnectionState = { status: "connected" };
const OFFLINE: ConnectionState = { status: "offline" };
const noSubscribe = () => () => undefined;

/** The server's copy as the screen holds it (`whole`: not a seed's end). */
interface ServerCopy extends ChatSnapshot {
  whole: boolean;
}

function useSession(props: ChatScreenProps) {
  const app = useChatApp();
  const [session, setSession] = useState<ChatSession | null>(() =>
    props.chatId
      ? app.registry.getOrCreate(props.chatId, () => ({
          messages: props.initialMessages,
          partial: props.partial,
          runId: props.activeRunId,
          model: props.model,
          effort: props.effort,
        }))
      : null,
  );
  // A stand-in for a new chat until its first message (never sends).
  const [placeholder] = useState(
    () => new Chat<ChatUIMessage>({ id: PLACEHOLDER_ID, messages: [] }),
  );
  const chat = session?.chat ?? placeholder;
  // What the chat opened with: history, never a scroll anchor
  // (`MessageList`'s `openedWith`), and so is anything that arrives above
  // it (the rest of a partial conversation).
  const [openedWith] = useState<ReadonlySet<string>>(
    () => new Set(chat.messages.map((message) => message.id)),
  );
  const [openedFrom] = useState(() => chat.messages[0]?.id ?? null);
  return { session, setSession, chat, openedWith, openedFrom };
}

/**
 * The server's copy of the chat: what the chat area handed in, then
 * whatever `reload()` fetches (after a turn, a refusal). Fetching it keeps
 * the screen mounted: no route refresh, no skeleton flash.
 */
function useServerCopy(props: ChatScreenProps, chatId: string | null) {
  const app = useChatApp();
  const [copy, setCopy] = useState<ServerCopy>(() => ({
    messages: props.initialMessages,
    whole: !props.partial,
    activeRunId: props.activeRunId,
    branches: props.branches,
    title: props.title,
  }));
  const [rendered, setRendered] = useState(props.initialMessages);
  if (rendered !== props.initialMessages) {
    setRendered(props.initialMessages);
    setCopy({
      messages: props.initialMessages,
      whole: !props.partial,
      activeRunId: props.activeRunId,
      branches: props.branches,
      title: props.title,
    });
  }
  async function reload() {
    if (!chatId) {
      return;
    }
    try {
      // From the network; the replica keeps what it fetched.
      const body = await app.sync.loadBody(chatId, { refresh: true });
      if (body) {
        setCopy({
          messages: body.messages,
          whole: true,
          activeRunId: body.activeRunId,
          branches: body.branches,
          title: body.chat.title,
        });
      }
    } catch {
      // Offline: the next reload catches up.
    }
  }
  return { copy, reload };
}

/**
 * Adopt the server's newer copy and attach to its active run. The rest of
 * a partial conversation joins above what is shown (`adoption`); never
 * while this tab is writing an answer (the turn's end loads a copy again).
 */
function useServerSync(session: ChatSession | null, copy: ServerCopy) {
  const sync = useEffectEvent(
    (messages: ChatUIMessage[], whole: boolean, runId: string | null) => {
      if (!session || session.busy) {
        return;
      }
      const shown = session.chat.messages;
      const next = adoption(shown, session.holdsAll(shown), messages, whole);
      if (next) {
        session.adopt(next);
      }
      if (runId) {
        session.resume(runId);
      } else {
        session.sendAfterLoss();
      }
    },
  );
  useEffect(() => {
    sync(copy.messages, copy.whole, copy.activeRunId);
  }, [copy.messages, copy.whole, copy.activeRunId]);
}

/** Tell the app which chat is on screen; viewing a chat reads it. */
function useViewedChat(chatId: string | null, unread: boolean) {
  const app = useChatApp();
  const show = useEffectEvent((id: string | null) => {
    app.setViewedChat(id);
    if (id && unread) {
      app.markRead(id);
    }
  });
  const hide = useEffectEvent(() => app.setViewedChat(null));
  useEffect(() => {
    show(chatId);
    return () => hide();
  }, [chatId]);
}

/**
 * The replica says the chat's content changed (a newer version: a branch
 * switch, a run started in another tab or device, a final save), or the
 * copy on screen is older than the replica's row: load it again. Never
 * while this tab is writing the answer (its stream is newer than any copy).
 */
function useReplicaFreshness(
  chatId: string | null,
  session: ChatSession | null,
  reload: () => Promise<void>,
) {
  const app = useChatApp();
  const synced = useSyncExternalStore(
    app.sync.subscribe,
    () => app.sync.getSnapshot().synced,
    () => false,
  );
  const changed = useEffectEvent((id: string) => {
    if (id === chatId && !session?.busy) {
      reload();
    }
  });
  useEffect(
    () => app.sync.on("content-changed", (id) => changed(id)),
    [app.sync],
  );
  const checkStale = useEffectEvent(() => {
    if (chatId && app.sync.isBodyStale(chatId)) {
      changed(chatId);
    }
  });
  useEffect(() => {
    if (synced) {
      checkStale();
    }
  }, [synced]);
}

/** The browser going offline mid-answer shows at once, not at the next fetch. */
function useOnlineStatus(session: ChatSession | null) {
  const changed = useEffectEvent((online: boolean) => {
    if (!session?.busy) {
      return;
    }
    const current = session.connection.get().status;
    if (!online) {
      session.connection.set({ status: "offline" });
    } else if (current === "offline") {
      session.connection.set({ status: "resumed" });
    }
  });
  useEffect(() => {
    const offline = () => changed(false);
    const online = () => changed(true);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);
}

/**
 * When an answer ends: announce it, and pick up the server's final copy
 * (versions, title) once. A first message the server refused (out of
 * credits, rate limited) never created the chat: there is nothing to read.
 * An answer that ended while the screen was kept out of view is picked up
 * when it shows again, but not announced: the reader was elsewhere.
 */
function useTurnEnd(
  session: ChatSession | null,
  status: string,
  saved: boolean,
  reload: () => Promise<void>,
  onEnd: () => void,
) {
  const app = useChatApp();
  const t = useTranslations("chat.screen");
  const tMessage = useTranslations("chat.message");
  const previous = useRef(status);
  const lastShown = useLastShown();
  function announceEnd() {
    if (session?.endedSummary) {
      // Not an answer: `useCompactNow` says how it went.
      return;
    }
    const cutShort = cutShortOf(session?.chat.messages.at(-1)?.metadata);
    app.announce(
      cutShort ? tMessage(`cutShort.${cutShort}`) : t("answerComplete"),
    );
  }
  const changed = useEffectEvent((next: string) => {
    // Ended before the screen was last shown: while it was out of view.
    const unseen = (session?.endedAt ?? 0) < lastShown.current;
    const was = previous.current;
    previous.current = next;
    if ((was === "streaming" || was === "submitted") && next !== was) {
      onEnd();
      if (next === "ready" && !unseen) {
        announceEnd();
      }
      if (saved) {
        // The run's last save and the title follow through the replica.
        reload();
      }
    }
  });
  useEffect(() => {
    changed(status);
  }, [status]);
}

function toFileParts(files: readonly UploadedAttachment[]): FileUIPart[] {
  return files.map((file) => ({
    type: "file",
    url: file.url,
    mediaType: file.mediaType,
    filename: file.filename,
  }));
}

function partsOf(text: string, files: FileUIPart[]): ChatUIMessage["parts"] {
  return text ? [...files, { type: "text", text }] : files;
}

function textOfMessage(message: ChatUIMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
}

/** Whether a message carries a paste whose text this tab still has. */
function hasPaste(message: ChatUIMessage | undefined): boolean {
  return (
    message?.parts.some(
      (part) => part.type === "file" && sentPaste(part.url)?.text !== undefined,
    ) ?? false
  );
}

function queueOf(messages: readonly ChatUIMessage[]): QueuedPrompt[] {
  return messages.map((message) => ({
    id: message.id,
    text: textOfMessage(message),
    files: message.parts.filter((part) => part.type === "file").length,
  }));
}

function contextOf(
  messages: readonly ChatUIMessage[],
  model: ModelId,
): ComposerContext | undefined {
  const last = messages.findLast(
    (message) => message.role === "assistant" && message.metadata?.usage,
  );
  const usage = last?.metadata?.usage;
  if (!usage) {
    return undefined;
  }
  // Everyone but an admin gets a percentage only (computed on the server
  // against the answering model's window), never token counts.
  if (!isFullUsage(usage)) {
    return usage.contextPercent === undefined
      ? undefined
      : { percent: usage.contextPercent };
  }
  // The context window holds what the latest model call read and wrote.
  // Summing the turn's calls would count a tool loop's history repeatedly.
  // Messages from before `contextTokens` existed fall back to the input.
  const used =
    usage.contextTokens ??
    usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return { used, limit: MODELS[model].contextWindow };
}

function sameContext(
  a: ComposerContext | undefined,
  b: ComposerContext | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return "percent" in a
    ? "percent" in b && a.percent === b.percent
    : "used" in b && a.used === b.used && a.limit === b.limit;
}

/**
 * The context meter's figures, the same object for as long as they are
 * the same: they are read from the messages, which change with every
 * streamed chunk, and a new object would render the composer again.
 */
function useContextMeter(
  messages: readonly ChatUIMessage[],
  model: ModelId,
): ComposerContext | undefined {
  const next = contextOf(messages, model);
  const [kept, setKept] = useState(next);
  if (!sameContext(kept, next)) {
    setKept(next);
    return next;
  }
  return kept;
}

async function loadTrace(messageId: string): Promise<RunData | null> {
  const response = await fetch(
    `/api/chats/messages/${encodeURIComponent(messageId)}/trace`,
  );
  return response.ok ? ((await response.json()) as RunData) : null;
}

/** The run inspector is for admins (the trace route answers them only). */
function traceLoaderFor(showUsage: boolean) {
  return showUsage ? loadTrace : undefined;
}

/**
 * Versions of replies, switched through the replica's queue; the chat area
 * brings the new branch when the replica says the content changed. A
 * refused switch loads the chat again.
 */
function useBranches(
  chatId: string | null,
  source: ChatSnapshot["branches"],
  reload: () => Promise<void>,
) {
  const app = useChatApp();
  const [pending, setPending] = useState<string | null>(null);
  const [shown, setShown] = useState(source);
  if (shown !== source) {
    setShown(source);
    setPending(null);
  }
  const refused = useEffectEvent((mutation: SyncMutation) => {
    if (mutation.name === "chat.branch" && mutation.args.chatId === chatId) {
      setPending(null);
      reload();
    }
  });
  useEffect(
    () => app.sync.on("refused", (mutation) => refused(mutation)),
    [app.sync],
  );
  const branches = Object.fromEntries(
    Object.entries(source).map(([id, info]) => [
      id,
      { index: info.index, count: info.count, pending: pending === id },
    ]),
  );
  /** Asks for the version; it shows once its messages are here. */
  function changeBranch(messageId: string, index: number): string | null {
    const target = source[messageId]?.siblingIds[index];
    if (!(chatId && target)) {
      return null;
    }
    setPending(messageId);
    app.sync.mutate({
      name: "chat.branch",
      args: { chatId, messageId: target },
    });
    return target;
  }
  return { branches, changeBranch };
}

/**
 * A request the server refused, to show under the conversation. When the
 * chat moved on elsewhere (an answer already running, the message already
 * sent), the server's copy is loaded and followed instead, and unsent text
 * goes back into the composer. So does a message whose pasted text the
 * server no longer has as a file: it is uploaded again from the text.
 */
function useRequestErrorRecovery(
  session: ChatSession | null,
  error: Error | undefined,
  restoreDraft: (message: ChatUIMessage, gone: boolean) => void,
  reload: () => Promise<void>,
): RequestErrorInfo | null {
  const info = error ? parseRequestError(error) : null;
  const code = info?.code;
  const recover = useEffectEvent((refused: string | undefined) => {
    const unsent = session?.chat.messages.at(-1);
    // A refused edit went back to its editor: the last message stays.
    const gone =
      refused === "attachment-unavailable" &&
      session?.refusedEdit.get() === null &&
      hasPaste(unsent);
    if (
      !session ||
      (refused !== "run-active" && refused !== "duplicate-message" && !gone)
    ) {
      return;
    }
    if (unsent?.role === "user" && (refused === "run-active" || gone)) {
      session.replaceMessages(session.chat.messages.slice(0, -1));
      restoreDraft(unsent, gone);
    }
    session.chat.clearError();
    // A refused first message made no chat: there is nothing to load.
    if (session.chat.messages.length > 0) {
      reload();
    }
  });
  useEffect(() => {
    recover(code);
  }, [code]);
  return code === "run-active" || code === "duplicate-message" ? null : info;
}

/**
 * Send the refused message again (same id: a duplicate is detected). After
 * an answer that had finished there is none, only a connection that was
 * lost (following a summary): load the chat again.
 */
function retryUnsent(session: ChatSession | null, reload: () => Promise<void>) {
  if (!session) {
    return;
  }
  const unsent = session.chat.messages.at(-1);
  session.chat.clearError();
  if (unsent?.role === "user") {
    session.chat.messages = session.chat.messages.slice(0, -1);
    session.chat
      .sendMessage({
        role: "user",
        id: unsent.id,
        parts: unsent.parts,
        metadata: { sentAt: Date.now() },
      })
      .catch(() => undefined);
  } else if (isRatableStatus(unsent?.metadata?.status)) {
    session.resumedRunId = null;
    reload();
  } else if (unsent) {
    session.chat.regenerate({ messageId: unsent.id }).catch(() => undefined);
  }
}

/**
 * The answer being written while the chat is busy: the last message, unless
 * it had finished (a summary of the chat is about to start).
 */
function beingWritten(last: ChatUIMessage | undefined): string | null {
  return last?.role === "assistant" && !isRatableStatus(last.metadata?.status)
    ? last.id
    : null;
}

/** What came by switching versions (nothing before the first message). */
function switchedInOf(
  session: ChatSession | null,
  messages: readonly ChatUIMessage[],
) {
  return session?.switchedInWith(messages);
}

/** Sending new text for a user message, as a new version of it. */
function useEditing(
  session: ChatSession | null,
  {
    waiting,
    afterModeSaved,
    onSent,
  }: {
    /** Something else comes first: nothing can be edited now. */
    waiting: boolean;
    afterModeSaved: (request: () => void) => void;
    onSent: (session: ChatSession) => void;
  },
) {
  const refused = useSyncExternalStore(
    session?.refusedEdit.subscribe ?? noSubscribe,
    () => session?.refusedEdit.get() ?? null,
    () => null,
  );
  /** Returns the new message's id. */
  function edit(messageId: string, text: string): string | null {
    if (!session || waiting) {
      return null;
    }
    const id = crypto.randomUUID();
    session.markLive();
    afterModeSaved(() =>
      session.afterCompactStart(() => {
        session.edit(id, messageId, text).catch(() => undefined);
      }),
    );
    onSent(session);
    return id;
  }
  /** The editor of a refused edit was closed: its error goes too. */
  function cancel() {
    session?.dismissRefusedEdit();
  }
  return { blocked: waiting, refused, edit, cancel };
}

/** The server has the chat once its answer streams (or has streamed). */
function savedOnServer(
  status: string,
  messages: readonly ChatUIMessage[],
): boolean {
  return (
    status === "streaming" ||
    messages.some((message) => message.role === "assistant")
  );
}

/**
 * The message the URL asks for (`?m=`). While the copy on the device has it
 * and this screen does not yet (another version was just chosen, and the
 * screen was out of view), it is about to be adopted: not asked for until
 * then, or it would be given up as missing.
 */
function useFocusMessage(
  chatId: string | null,
  messages: readonly ChatUIMessage[],
  partial: boolean,
): string | null {
  const app = useChatApp();
  const wanted = useSearchParams().get(FOCUS_MESSAGE_PARAM);
  if (!(wanted && chatId) || partial) {
    return wanted;
  }
  const has = (list: readonly ChatUIMessage[] | undefined) =>
    list?.some((message) => message.id === wanted) ?? false;
  return !has(messages) && has(app.sync.peekBody(chatId)?.messages)
    ? null
    : wanted;
}

/** Drop `?m=` once handled: a reload or a copied link opens the chat plainly. */
function dropFocusParam() {
  const url = new URL(window.location.href);
  if (url.searchParams.has(FOCUS_MESSAGE_PARAM)) {
    url.searchParams.delete(FOCUS_MESSAGE_PARAM);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }
}

/**
 * Point the address bar at the chat once the server has it (`saved`), so
 * a reload or a shared link never asks for a chat that does not exist yet.
 */
function useChatUrl(chatId: string | null, saved: boolean, isNew: boolean) {
  useEffect(() => {
    const path = `/chat/${chatId}`;
    if (isNew && chatId && saved && window.location.pathname === "/") {
      window.history.replaceState(null, "", path);
    }
  }, [chatId, saved, isNew]);
}

/**
 * Once the server answers the message this tab sent (never before: a
 * refused edit would leave a copy cut off at it), the replica keeps a copy of the chat with it, marked older than
 * the server's row: a reload mid-answer shows the question at once and then
 * fetches the rest.
 */
function useSentCheckpoint(
  session: ChatSession | null,
  messages: readonly ChatUIMessage[],
  /** The answer arrives: the server took the message. */
  answering: boolean,
  branches: ChatSnapshot["branches"],
) {
  const app = useChatApp();
  const lastUser = messages.findLast((message) => message.role === "user");
  const kept = useRef<string | null>(null);
  const keep = useEffectEvent((messageId: string) => {
    // Only the whole conversation is a body: the end of one kept as the
    // chat would be served later as all of it.
    if (
      !session ||
      kept.current === messageId ||
      !session.holdsAll(session.chat.messages)
    ) {
      return;
    }
    const row = app.findChat(session.id);
    const index = messages.findLastIndex((message) => message.id === messageId);
    // Answered already ("Compact now" runs after the answer): this copy,
    // cut at the question, would lose it.
    const answered = messages
      .slice(index + 1)
      .some(({ metadata }) => isRatableStatus(metadata?.status));
    if (!row || index < 0 || answered) {
      return;
    }
    kept.current = messageId;
    const base = app.sync.peekBody(session.id);
    app.sync.putBody({
      chat: { ...row, contentVersion: base?.chat.contentVersion ?? 0 },
      messages: messages.slice(0, index + 1),
      activeRunId: session.runId,
      branches,
      feedback: base?.feedback ?? {},
      branchedFrom: base?.branchedFrom ?? null,
    });
  });
  const lastUserId = lastUser?.id;
  useEffect(() => {
    if (answering && lastUserId) {
      keep(lastUserId);
    }
  }, [answering, lastUserId]);
}

/**
 * Offline (the replica cannot reach the server) with no answer coming:
 * nothing can be sent, and the composer's connection pill says so.
 */
function useOfflineComposer(
  busy: boolean,
  connection: ConnectionState,
): { sendBlocked: boolean; connection: ConnectionState } {
  const app = useChatApp();
  const offline = useSyncExternalStore(
    app.sync.subscribe,
    () => app.sync.getSnapshot().offline,
    () => false,
  );
  const sendBlocked = offline && !busy;
  return {
    sendBlocked,
    connection:
      sendBlocked && connection.status === "connected" ? OFFLINE : connection,
  };
}

/** Dictation for the composer when the server offers it. */
function useDictationOption(
  enabled: boolean | undefined,
): ComposerDictation | undefined {
  const app = useChatApp();
  if (!enabled) {
    return undefined;
  }
  return {
    client: dictationClient,
    // The session is charged as it ends: the meter moves, here and in
    // other tabs.
    onSessionEnd: () => {
      app.credits.refresh();
      setTimeout(() => app.credits.refresh(), DICTATION_CREDITS_SETTLE_MS);
      app.broadcast({ type: "credits-changed" });
    },
  };
}

export function ChatScreen(props: ChatScreenProps) {
  const t = useTranslations("chat.screen");
  const tAttachment = useTranslations("chat.attachment");
  const app = useChatApp();
  const reportWeight = use(ScreenWeightContext);
  const { session, setSession, chat, openedWith, openedFrom } =
    useSession(props);
  const {
    messages,
    status,
    error,
    experimental_queuedMessages: queued,
  } = useChat({ chat, experimental_throttle: 40 });
  const chatId = session?.id ?? null;
  const draftKey = chatId ?? "new";
  const draft = useDraft(draftKey);
  const replies = useReplies(draftKey);
  const rootRef = useRef<HTMLDivElement>(null);
  const attachments = useDraftAttachments(rootRef, {
    chatKey: draftKey,
    recordings: props.dictation,
    onCharged: () => {
      app.credits.refresh();
      app.broadcast({ type: "credits-changed" });
    },
  });
  const [selection, setSelection] = useState({
    model: props.model,
    effort: props.effort,
  });
  const [stopping, setStopping] = useState(false);
  // Before the first message there is no session (and nothing to time).
  const [noSession] = useState<ReasoningTimes>(() => ({
    times: new Map(),
    measuring: () => true,
  }));
  const reasoningTimes: ReasoningTimes = session?.reasoning ?? noSession;
  const connection = useSyncExternalStore(
    session?.connection.subscribe ?? noSubscribe,
    () => session?.connection.get() ?? CONNECTED,
    () => CONNECTED,
  );
  const listItem = useSyncExternalStore(
    app.sync.subscribe,
    () => (chatId ? app.findChat(chatId) : undefined),
    () => undefined,
  );
  const busy = status === "submitted" || status === "streaming";
  const offline = useOfflineComposer(busy, connection);
  const last = messages.at(-1);
  const streamingId = busy ? beingWritten(last) : null;

  const saved = savedOnServer(status, messages);
  // Only a new chat's screen, and only while the URL is still the new
  // chat's: a screen being left must not take the address back.
  useChatUrl(chatId, saved, props.chatId === null);
  const { copy, reload } = useServerCopy(props, chatId);
  useServerSync(session, copy);
  // The list shows the conversation's end only, until the rest is in.
  const partial = session !== null && !session.holdsAll(messages);
  const focusMessageId = useFocusMessage(chatId, messages, partial);
  useViewedChat(chatId, props.unread);
  useOnlineStatus(session);
  useReplicaFreshness(chatId, session, reload);
  useSentCheckpoint(session, messages, status === "streaming", copy.branches);
  useTurnEnd(session, status, saved, reload, () => setStopping(false));

  const { branches, changeBranch } = useBranches(chatId, copy.branches, reload);
  const feedback = useMessageFeedback(props.initialFeedback, chatId !== null);

  const branchOff = useBranchOff(chatId);
  const branchOrigin = useBranchOrigin(props.branchedFrom);

  const permission = usePermissionMode(props.permissionMode);

  /**
   * Run `request` (anything that starts or continues a turn) once a
   * permission change being saved has landed: the server reads the saved
   * mode when a turn starts, so "switch to ask, then send" never runs in
   * the old mode. At once when nothing is being saved.
   */
  function afterModeSaved(request: () => void) {
    if (app.permissions.isSaving()) {
      app.permissions.settled().then(request);
    } else {
      request();
    }
  }
  function focusComposer() {
    rootRef.current?.querySelector("textarea")?.focus();
  }

  /** A message comes back to be edited, its files included. */
  function putBack(message: ChatUIMessage, gone = false) {
    draft.putBack(textOfMessage(message));
    attachments.putBack(
      message.parts.filter((part) => part.type === "file"),
      gone,
    );
  }

  /** Attach a long paste. The field stays as it was: say what happened. */
  function pasteText(text: string): boolean {
    const name = attachments.addPaste(text);
    if (name !== null) {
      app.announce(tAttachment("attached", { name }));
    }
    return name !== null;
  }

  /** A pasted attachment's text, where the caret is. */
  function attachmentToText(localId: string) {
    const text = attachments.takeText(localId);
    if (text === undefined) {
      return;
    }
    const field = rootRef.current?.querySelector<HTMLTextAreaElement>(
      '[data-slot="prompt-input-textarea"]',
    );
    const at = field?.selectionEnd ?? draft.value.length;
    draft.setValue(draft.value.slice(0, at) + text + draft.value.slice(at));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(at + text.length, at + text.length);
    });
  }

  function startSession(): ChatSession {
    if (session) {
      return session;
    }
    const id = crypto.randomUUID();
    const created = app.registry.getOrCreate(id, () => ({
      messages: [],
      runId: null,
      model: selection.model,
      effort: selection.effort,
    }));
    setSession(created);
    app.sync.addLocalChat(
      newListItem(id, { modelId: selection.model, effort: selection.effort }),
    );
    props.onStarted?.(id);
    clearDraft("new");
    return created;
  }

  /**
   * What every sent message sets off besides the request itself.
   * Declared before `deliver` calls it: the compiler skips the whole
   * component otherwise, and every row renders on every keystroke.
   */
  function noteSent(target: ChatSession) {
    rememberModelChoice(selection);
    // The spinner until the server's row says it runs.
    app.sync.overlay(
      target.id,
      { running: true, lastMessageAt: new Date().toISOString() },
      "running",
      RUN_OVERLAY_MS,
    );
  }

  /** Send a user message. Reads nothing of the composer's draft. */
  function deliver(text: string, files: FileUIPart[]) {
    const parts = partsOf(text, files);
    if (parts.length === 0) {
      return;
    }
    const target = startSession();
    afterModeSaved(() =>
      target.afterCompactStart(() => {
        target.markLive();
        target.chat.clearError();
        target.chat
          .sendMessage({
            role: "user",
            parts,
            metadata: { sentAt: Date.now() },
          })
          .catch(() => undefined);
      }),
    );
    noteSent(target);
  }

  function send() {
    const own = draft.value.trim();
    if (
      offline.sendBlocked ||
      attachments.held ||
      !(own || replies.pending || attachments.ready > 0) ||
      attachments.refresh()
    ) {
      return;
    }
    deliver(
      formatReplies(replies.take(), own),
      toFileParts(attachments.take()),
    );
    draft.clear();
    focusComposer();
  }

  /** A "Continue" button's message: what the user was typing stays. */
  function sendContinue(text: string) {
    if (!offline.sendBlocked) {
      deliver(text, []);
      focusComposer();
    }
  }

  /**
   * The replies alone, from beside a passage: what is being written in the
   * composer, and its files, stay there. (The field refuses while offline.)
   * Moves no focus: the popup is still open, and closes on losing it.
   */
  function sendReplies() {
    deliver(formatReplies(replies.take()), []);
  }

  const editing = useEditing(session, {
    // An edit empties the queue (the SDK's rule), so it waits for it.
    waiting: [busy, offline.sendBlocked, queued.length > 0].includes(true),
    afterModeSaved,
    onSent: (target) => {
      noteSent(target);
      focusComposer();
    },
  });

  function stop() {
    if (!session) {
      return;
    }
    setStopping(true);
    session.stop();
  }

  /**
   * The composer's text as an answer (taken), when it can be one; replies to
   * passages keep waiting for the next message. Declared
   * before the tray takes it: the compiler memoizes a function only where
   * it is declared before use.
   */
  function takeDraft(): string | null {
    const text = draft.value.trim();
    if (!text || attachments.items.length > 0) {
      return null;
    }
    draft.clear();
    return text;
  }

  // What the latest answer waits for sits on the composer (`chat-tray.tsx`).
  const tray = useChatTrayState({
    chatId,
    last,
    busy,
    onApproval: (id, approved) => {
      afterModeSaved(() => {
        Promise.resolve(
          session?.chat.addToolApprovalResponse({ id, approved }),
        ).catch(() => undefined);
      });
    },
    onAnswer: (toolCallId, output) => {
      afterModeSaved(() => {
        Promise.resolve(
          session?.chat.addToolOutput({
            tool: ASK_USER_TOOL,
            toolCallId,
            output,
          }),
        ).catch(() => undefined);
      });
    },
    onContinue: sendContinue,
    sendBlocked: offline.sendBlocked,
    takeDraft,
  });

  /** Send, or answer the tray's question with the typed text. */
  function submit() {
    const text = tray.typed ? takeDraft() : null;
    if (tray.typed && text) {
      tray.typed.answer(text);
      return;
    }
    send();
  }

  useChatShortcuts({ onStop: busy ? stop : undefined, focusComposer });

  const requestError = useRequestErrorRecovery(session, error, putBack, reload);

  const title = listItem?.title ?? copy.title;
  const context = useContextMeter(messages, selection.model);
  const compactNow = useCompactNow({
    session,
    last,
    busy,
    offline: offline.sendBlocked,
    reload,
  });
  const dictation = useDictationOption(props.dictation);

  // Its own element (not inside the welcome's condition): the compiler then
  // keeps it while only the draft changes, and typing renders no message.
  const conversation = (
    <MessageList
      messages={messages}
      streamingId={streamingId}
      submitted={status === "submitted"}
      busy={busy}
      branches={branches}
      onBranchChange={changeBranch}
      onRegenerate={(messageId) => {
        if (session) {
          afterModeSaved(() =>
            session.afterCompactStart(() => session.regenerate(messageId)),
          );
        }
      }}
      onEdit={editing.edit}
      editBlocked={editing.blocked}
      refusedEdit={editing.refused}
      onEditCancel={editing.cancel}
      onBranchOff={branchOff}
      branchOrigin={branchOrigin}
      loadTrace={traceLoaderFor(props.showUsage)}
      feedback={feedback.feedback}
      onRate={feedback.onRate}
      requestError={requestError}
      onRetryRequest={() => afterModeSaved(() => retryUnsent(session, reload))}
      focusMessageId={focusMessageId}
      onFocusHandled={dropFocusParam}
      onWindowChange={(count) => {
        if (chatId) {
          reportWeight?.(chatId, count);
        }
      }}
      openedWith={openedWith}
      switchedIn={switchedInOf(session, messages)}
      openedFrom={openedFrom}
      partial={partial}
      onNeedEarlier={props.onNeedEarlier}
      tray={tray.value}
      reply={{
        replies,
        onSend: sendReplies,
        sendBlocked: offline.sendBlocked,
        onDone: focusComposer,
      }}
    />
  );

  return (
    <ReasoningTimesProvider times={reasoningTimes}>
      <FileDropArea
        onFiles={attachments.add}
        className="flex h-dvh min-h-0 flex-col"
      >
        <AppHeader
          title={
            chatId ? (
              <span
                data-slot="chat-title"
                className="transition-opacity duration-200"
              >
                {title ?? t("untitled")}
              </span>
            ) : null
          }
          onNewChat={app.startNewChat}
        />
        {app.mock ? <MockBanner /> : null}
        {messages.length === 0 && !busy ? (
          <NewChatWelcome
            name={props.userName}
            onSuggestion={(prompt) => {
              draft.setValue(prompt);
              focusComposer();
            }}
          />
        ) : (
          conversation
        )}
        <div
          className={`${CONTENT_WIDTH} shrink-0 pb-[max(env(safe-area-inset-bottom),0.75rem)]`}
        >
          <ReplyDockSlot
            replies={replies}
            onSend={sendReplies}
            sendBlocked={offline.sendBlocked}
          >
            <Composer
              rootRef={rootRef}
              value={draft.value}
              onValueChange={draft.setValue}
              onSubmit={submit}
              tray={tray.tray}
              placeholder={tray.typed?.placeholder}
              onStop={stop}
              status={status}
              stopping={stopping}
              attachments={attachments.items}
              onAddFiles={attachments.add}
              recordings={props.dictation}
              onRemoveAttachment={attachments.remove}
              onRetryAttachment={attachments.retry}
              onPasteText={pasteText}
              onAttachmentToText={attachmentToText}
              queue={queueOf(queued)}
              onRemoveQueued={(id) => chat.experimental_removeQueuedMessage(id)}
              onEditQueued={(id) => {
                const item = queued.find((message) => message.id === id);
                chat.experimental_removeQueuedMessage(id);
                if (item) {
                  putBack(item);
                  focusComposer();
                }
              }}
              model={selection.model}
              effort={selection.effort}
              onModelChange={(next) => {
                setSelection(next);
                rememberModelChoice(next);
                session?.select(next.model, next.effort);
              }}
              permission={{
                mode: permission.mode,
                saving: permission.saving,
                onChange: permission.change,
              }}
              context={context}
              onCompact={compactNow}
              connection={offline.connection}
              sendBlocked={offline.sendBlocked}
              onReconnect={() => {
                if (offline.sendBlocked) {
                  void app.sync.requestPull("reconnect");
                } else {
                  reload();
                }
              }}
              footer={t("disclaimer")}
              dictation={dictation}
              covered={replies.editing?.docked}
              replies={{
                replies: replies.items,
                onOpen: (id) => replies.open(id, { reveal: true }),
                onRemove: replies.remove,
                onPoint: replies.point,
              }}
            />
          </ReplyDockSlot>
        </div>
        <FeedbackDialog {...feedback.dialog} />
      </FileDropArea>
    </ReasoningTimesProvider>
  );
}

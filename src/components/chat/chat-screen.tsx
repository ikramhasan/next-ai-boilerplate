"use client";

import { Chat, useChat } from "@ai-sdk/react";
import type { FileUIPart } from "ai";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import type { RunData } from "@/components/ui/run-inspector";
import { selectBranchAction } from "@/lib/ai/chat/actions";
import { type ChatUIMessage, isFullUsage } from "@/lib/ai/chat/types";
import { type Effort, MODELS, type ModelId } from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import {
  type ChatSession,
  type ConnectionState,
  shouldAdopt,
} from "@/lib/chat-ui/chat-session";
import type { ChatSnapshot } from "@/lib/chat-ui/chat-snapshot";
import { parseRequestError, type RequestErrorInfo } from "@/lib/chat-ui/errors";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import { rememberModelChoice } from "@/lib/chat-ui/preferences";
import type { UploadedAttachment } from "@/lib/chat-ui/uploads";
import { dictationClient } from "@/lib/dictation/client";
import type { ChatFeedback } from "@/lib/feedback/types";
import { newListItem, useChatApp } from "./chat-app-provider";
import { ChatTrayProvider, useChatTrayState } from "./chat-tray";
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
import { useChatShortcuts } from "./use-chat-shortcuts";
import { clearDraft, useDraft } from "./use-draft";
import { useDraftAttachments } from "./use-draft-attachments";
import { useMessageFeedback } from "./use-message-feedback";
import { usePermissionMode } from "./use-permission-mode";

/*
 * A conversation wired to the durable backend. The page hands it what the
 * server loaded; from there:
 *
 * - The chat's session (AI SDK `Chat` + run id + connection) comes from the
 *   tab's registry, so it outlives this component: leave a chat mid-answer
 *   and come back, and it is still streaming.
 * - A new chat gets its id when the first message is sent; the URL becomes
 *   /chat/<id> with `history.replaceState` (no navigation, no flash) once
 *   the server has saved the chat, which it does just after starting the
 *   run: its answer streaming is the signal. A reload before that lands on
 *   a new chat, not on "chat not found".
 * - On load, and whenever the server's copy changes (refresh, branch
 *   switch, another tab started a run), the newer copy is adopted and an
 *   active run is resumed. A run that finished while away just shows.
 * - Stop calls the stop route; the partial answer arrives as "stopped".
 */

export interface ChatScreenProps {
  /** Null for a new chat. */
  chatId: string | null;
  initialMessages: ChatUIMessage[];
  activeRunId: string | null;
  model: ModelId;
  effort: Effort;
  title: string | null;
  unread: boolean;
  /** Sibling versions of messages that have them. */
  branches: ChatSnapshot["branches"];
  userName?: string;
  /**
   * The viewer is an admin: offer the run inspector. (Usage figures come
   * only to admins from the server; nothing to hide here.)
   */
  showUsage: boolean;
  /** The server offers dictation (`isDictationEnabled()`): a microphone. */
  dictation?: boolean;
  /** The user's ratings of this chat's answers (none for a new chat). */
  initialFeedback?: ChatFeedback;
  /**
   * The account's permission mode as this render read it (null: not read;
   * the picker waits for the shared store).
   */
  permissionMode: PermissionModeSeed | null;
}

const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";
/** A dictation is charged as it ends; look again once it has settled. */
const DICTATION_CREDITS_SETTLE_MS = 3000;
const CONNECTED: ConnectionState = { status: "connected" };
const noSubscribe = () => () => undefined;

function useSession(props: ChatScreenProps) {
  const app = useChatApp();
  const [session, setSession] = useState<ChatSession | null>(() =>
    props.chatId
      ? app.registry.getOrCreate(props.chatId, () => ({
          messages: props.initialMessages,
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
  return { session, setSession, chat: session?.chat ?? placeholder };
}

/**
 * The server's copy of the chat: what the page rendered, then whatever the
 * chat route returns on `reload()` (after a turn, a branch switch, a run
 * started elsewhere). Fetching it keeps the page mounted: no route refresh,
 * no skeleton flash.
 */
function useServerCopy(props: ChatScreenProps, chatId: string | null) {
  const [copy, setCopy] = useState<ChatSnapshot>(() => ({
    messages: props.initialMessages,
    activeRunId: props.activeRunId,
    branches: props.branches,
    title: props.title,
  }));
  const [rendered, setRendered] = useState(props.initialMessages);
  if (rendered !== props.initialMessages) {
    setRendered(props.initialMessages);
    setCopy({
      messages: props.initialMessages,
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
      const response = await fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
        cache: "no-store",
      });
      if (response.ok) {
        setCopy((await response.json()) as ChatSnapshot);
      }
    } catch {
      // Offline: the next reload catches up.
    }
  }
  return { copy, reload };
}

/** Adopt the server's newer copy and attach to its active run. */
function useServerSync(
  session: ChatSession | null,
  initialMessages: ChatUIMessage[],
  activeRunId: string | null,
) {
  const sync = useEffectEvent(
    (messages: ChatUIMessage[], runId: string | null) => {
      if (!session || session.busy) {
        return;
      }
      if (shouldAdopt(session.chat.messages, messages)) {
        session.chat.messages = messages;
      }
      if (runId) {
        session.resume(runId);
      }
    },
  );
  useEffect(() => {
    sync(initialMessages, activeRunId);
  }, [initialMessages, activeRunId]);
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
 * A run started somewhere else (another tab or device): load it. The other
 * tab says so before the server has recorded the turn, so this keeps
 * re-reading (every 1.5 s) until it has attached or the run is over.
 */
function useFollowRemoteRun(
  session: ChatSession | null,
  running: boolean,
  reload: () => Promise<void>,
) {
  const follow = useEffectEvent(() => {
    if (
      session &&
      !session.busy &&
      !session.stopping &&
      Date.now() - session.endedAt > 8000
    ) {
      reload();
    }
  });
  useEffect(() => {
    if (!running) {
      return;
    }
    follow();
    const timer = setInterval(follow, 1500);
    return () => clearInterval(timer);
  }, [running]);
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
 */
function useTurnEnd(
  status: string,
  saved: boolean,
  reload: () => Promise<void>,
  onEnd: () => void,
) {
  const app = useChatApp();
  const t = useTranslations("chat.screen");
  const previous = useRef(status);
  const changed = useEffectEvent((next: string) => {
    const was = previous.current;
    previous.current = next;
    if ((was === "streaming" || was === "submitted") && next !== was) {
      onEnd();
      if (next === "ready") {
        app.announce(t("answerComplete"));
      }
      if (saved) {
        // Now, and once more after the run's last save and the title.
        reload();
        setTimeout(reload, 2500);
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

function textOfMessage(message: ChatUIMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");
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

/** Versions of replies, switched on the server, then shown after a refresh. */
function useBranches(
  chatId: string | null,
  source: ChatSnapshot["branches"],
  reload: () => Promise<void>,
) {
  const [pending, setPending] = useState<string | null>(null);
  const branches = Object.fromEntries(
    Object.entries(source).map(([id, info]) => [
      id,
      { index: info.index, count: info.count, pending: pending === id },
    ]),
  );
  /** Resolves `true` once the server switched and its copy is loading. */
  function changeBranch(messageId: string, index: number): Promise<boolean> {
    const target = source[messageId]?.siblingIds[index];
    if (!(chatId && target)) {
      return Promise.resolve(false);
    }
    setPending(messageId);
    return selectBranchAction({ chatId, messageId: target })
      .then(async (result) => {
        if (result.ok) {
          await reload();
        }
        return result.ok;
      })
      .catch(() => false)
      .finally(() => setPending(null));
  }
  return { branches, changeBranch };
}

/**
 * A request the server refused, to show under the conversation. When the
 * chat moved on elsewhere (an answer already running, the message already
 * sent), the server's copy is loaded and followed instead, and unsent text
 * goes back into the composer.
 */
function useRequestErrorRecovery(
  session: ChatSession | null,
  error: Error | undefined,
  restoreDraft: (text: string) => void,
  reload: () => Promise<void>,
): RequestErrorInfo | null {
  const info = error ? parseRequestError(error) : null;
  const code = info?.code;
  const recover = useEffectEvent((refused: string | undefined) => {
    if (
      !session ||
      (refused !== "run-active" && refused !== "duplicate-message")
    ) {
      return;
    }
    const unsent = session.chat.messages.at(-1);
    if (unsent?.role === "user" && refused === "run-active") {
      session.chat.messages = session.chat.messages.slice(0, -1);
      restoreDraft(textOfMessage(unsent));
    }
    session.chat.clearError();
    reload();
  });
  useEffect(() => {
    recover(code);
  }, [code]);
  return code === "run-active" || code === "duplicate-message" ? null : info;
}

/** Send the refused message again (same id: a duplicate is detected). */
function retryUnsent(session: ChatSession | null) {
  if (!session) {
    return;
  }
  const unsent = session.chat.messages.at(-1);
  session.chat.clearError();
  if (unsent?.role === "user") {
    session.chat.messages = session.chat.messages.slice(0, -1);
    session.chat
      .sendMessage({ role: "user", id: unsent.id, parts: unsent.parts })
      .catch(() => undefined);
  } else if (unsent) {
    session.chat.regenerate({ messageId: unsent.id }).catch(() => undefined);
  }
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
function useChatUrl(chatId: string | null, saved: boolean) {
  useEffect(() => {
    const path = `/chat/${chatId}`;
    if (chatId && saved && window.location.pathname !== path) {
      window.history.replaceState(null, "", path);
    }
  }, [chatId, saved]);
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
  const app = useChatApp();
  const { session, setSession, chat } = useSession(props);
  const {
    messages,
    status,
    error,
    experimental_queuedMessages: queued,
  } = useChat({ chat, experimental_throttle: 40 });
  const chatId = session?.id ?? null;
  const draft = useDraft(chatId ?? "new");
  const attachments = useDraftAttachments();
  const [selection, setSelection] = useState({
    model: props.model,
    effort: props.effort,
  });
  const [stopping, setStopping] = useState(false);
  const [fallbackTimes] = useState(
    () => new Map<string, { start: number; end?: number }>(),
  );
  const reasoningTimes: ReasoningTimes = {
    times: session?.reasoningTimes ?? fallbackTimes,
    measuring: () => session?.live ?? true,
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const focusMessageId = useSearchParams().get(FOCUS_MESSAGE_PARAM);
  const connection = useSyncExternalStore(
    session?.connection.subscribe ?? noSubscribe,
    () => session?.connection.get() ?? CONNECTED,
    () => CONNECTED,
  );
  const listItem = useSyncExternalStore(
    app.list.subscribe,
    () => (chatId ? app.list.find(chatId) : undefined),
    () => undefined,
  );
  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  const streamingId = busy && last?.role === "assistant" ? last.id : null;

  const saved = savedOnServer(status, messages);
  useChatUrl(chatId, saved);
  const { copy, reload } = useServerCopy(props, chatId);
  useServerSync(session, copy.messages, copy.activeRunId);
  useViewedChat(chatId, props.unread);
  useFollowRemoteRun(session, listItem?.running ?? false, reload);
  useOnlineStatus(session);
  useTurnEnd(status, saved, reload, () => setStopping(false));

  const { branches, changeBranch } = useBranches(chatId, copy.branches, reload);
  const feedback = useMessageFeedback(props.initialFeedback, chatId !== null);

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
    app.list.addLocal(
      newListItem(id, { modelId: selection.model, effort: selection.effort }),
    );
    clearDraft("new");
    return created;
  }

  function send(textOverride?: string) {
    const text = (textOverride ?? draft.value).trim();
    if (attachments.uploading || (!text && attachments.ready === 0)) {
      return;
    }
    const target = startSession();
    target.live = true;
    const files = toFileParts(attachments.take());
    afterModeSaved(() => {
      target.chat.clearError();
      target.chat
        .sendMessage({
          role: "user",
          parts: [...files, ...(text ? [{ type: "text" as const, text }] : [])],
        })
        .catch(() => undefined);
    });
    draft.clear();
    rememberModelChoice(selection);
    app.list.override(target.id, {
      running: true,
      lastMessageAt: new Date().toISOString(),
    });
    app.broadcast({ type: "run-started", chatId: target.id });
    focusComposer();
  }

  /**
   * Send new text for one of the chat's user messages: a new version of it
   * (the server keeps the old one as a sibling) with the same files, and an
   * answer to it. The list drops everything after it until the answer comes.
   */
  function edit(messageId: string, text: string) {
    const original = session?.chat.messages.find(
      (message) => message.id === messageId,
    );
    if (!(session && original)) {
      return;
    }
    const files = original.parts.flatMap((part) =>
      part.type === "file"
        ? [
            {
              type: "file" as const,
              url: part.url,
              mediaType: part.mediaType,
              filename: part.filename,
            },
          ]
        : [],
    );
    const id = crypto.randomUUID();
    session.edits.set(id, messageId);
    session.live = true;
    afterModeSaved(() => {
      session.chat.clearError();
      session.chat
        .sendMessage({
          messageId,
          id,
          role: "user",
          parts: [...files, ...(text ? [{ type: "text" as const, text }] : [])],
        })
        .catch(() => undefined);
    });
    app.list.override(session.id, {
      running: true,
      lastMessageAt: new Date().toISOString(),
    });
    app.broadcast({ type: "run-started", chatId: session.id });
  }

  function stop() {
    if (!session) {
      return;
    }
    setStopping(true);
    session.stop();
  }

  // What the latest answer waits for sits on the composer (`chat-tray.tsx`).
  const tray = useChatTrayState({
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
    onContinue: (text) => send(text),
    takeDraft,
  });

  /** The composer's text as an answer (taken), when it can be one. */
  function takeDraft(): string | null {
    const text = draft.value.trim();
    if (!text || attachments.items.length > 0) {
      return null;
    }
    draft.clear();
    return text;
  }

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

  const requestError = useRequestErrorRecovery(
    session,
    error,
    (text) => draft.setValue(text),
    reload,
  );

  const title = listItem?.title ?? copy.title;
  const dictation = useDictationOption(props.dictation);

  return (
    <ChatTrayProvider value={tray.value}>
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
            <MessageList
              messages={messages}
              streamingId={streamingId}
              submitted={status === "submitted"}
              busy={busy}
              branches={branches}
              onBranchChange={changeBranch}
              onRegenerate={(messageId) => {
                if (session) {
                  session.live = true;
                  afterModeSaved(() => {
                    session.chat
                      .regenerate({ messageId })
                      .catch(() => undefined);
                  });
                }
              }}
              onEdit={edit}
              loadTrace={traceLoaderFor(props.showUsage)}
              feedback={feedback.feedback}
              onRate={feedback.onRate}
              requestError={requestError}
              onRetryRequest={() => afterModeSaved(() => retryUnsent(session))}
              focusMessageId={focusMessageId}
              onFocusHandled={dropFocusParam}
            />
          )}
          <div
            className={`${CONTENT_WIDTH} shrink-0 pb-[max(env(safe-area-inset-bottom),0.75rem)]`}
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
              onRemoveAttachment={attachments.remove}
              onRetryAttachment={attachments.retry}
              queue={queueOf(queued)}
              onRemoveQueued={(id) => chat.experimental_removeQueuedMessage(id)}
              onEditQueued={(id) => {
                const item = queued.find((message) => message.id === id);
                chat.experimental_removeQueuedMessage(id);
                if (item) {
                  draft.setValue(textOfMessage(item));
                  focusComposer();
                }
              }}
              model={selection.model}
              effort={selection.effort}
              onModelChange={(next) => {
                setSelection(next);
                rememberModelChoice(next);
                if (session) {
                  session.model = next.model;
                  session.effort = next.effort;
                }
              }}
              permission={{
                mode: permission.mode,
                saving: permission.saving,
                onChange: permission.change,
              }}
              context={contextOf(messages, selection.model)}
              connection={connection}
              onReconnect={() => {
                reload();
              }}
              footer={t("disclaimer")}
              dictation={dictation}
            />
          </div>
          <FeedbackDialog {...feedback.dialog} />
        </FileDropArea>
      </ReasoningTimesProvider>
    </ChatTrayProvider>
  );
}

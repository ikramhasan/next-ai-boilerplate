import { Chat } from "@ai-sdk/react";
import { isToolUIPart } from "ai";
import {
  isCompactionRow,
  withoutCompactionRow,
} from "@/lib/ai/chat/compaction";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { readyToContinue } from "./auto-send";
import { parseRefusal, type RequestErrorInfo } from "./errors";
import { createChatTransport } from "./transport";

/*
 * One open conversation in this tab: the AI SDK `Chat` (messages, status,
 * the send queue), the run it is attached to, the model selection, and the
 * connection state the composer shows.
 *
 * Entries live in a per-tab registry (created by the app's client provider,
 * never at module level, so a server render can't share them between
 * users). Pages come and go (Next keeps recent ones hidden, then drops
 * them); the entry and its stream stay, so a chat you leave keeps streaming
 * and is exactly where it was when you come back.
 */

export type ConnectionState =
  | { status: "connected" }
  | { status: "reconnecting"; attempt: number }
  | { status: "offline" }
  | { status: "resumed" }
  | { status: "completed-away" };

/** One value the screen subscribes to. */
class ValueStore<T> {
  private readonly listeners = new Set<() => void>();

  constructor(private state: T) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = (): T => this.state;

  set(state: T) {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** An edit the server refused: the message it was for, and its text. */
export interface RefusedEdit {
  messageId: string;
  text: string;
}

/** An edit on its way, until the server starts its turn. */
interface SentEdit {
  /** The new message's id. */
  id: string;
  /** The stored user message it replaces. */
  editOf: string;
  text: string;
  /** That message never reached the server: this is its first version. */
  first: boolean;
  /** What the session showed, for when the server refuses. */
  before: ChatUIMessage[];
  partialHead: string | null;
  unsentId: string | null;
}

export interface ChatSessionEvents {
  /** A turn this tab streamed ended (finished, stopped, failed, cut). */
  onTurnEnd(session: ChatSession, message: ChatUIMessage): void;
}

export interface ChatSessionInit {
  messages: ChatUIMessage[];
  /**
   * `messages` are the conversation's end only (a hard load's seed,
   * `chat-seed.ts`): the earlier ones arrive later.
   */
  partial?: boolean;
  runId: string | null;
  model: ModelId;
  effort: Effort;
}

export class ChatSession {
  readonly id: string;
  readonly chat: Chat<ChatUIMessage>;
  readonly connection = new ValueStore<ConnectionState>({
    status: "connected",
  });
  /** The last edit, if the server refused it (its editor opens again). */
  readonly refusedEdit = new ValueStore<RefusedEdit | null>(null);
  runId: string | null;
  model: ModelId;
  effort: Effort;
  /** The run a resume was started for, so it is started only once. */
  resumedRunId: string | null = null;
  /** The stop route was called and the run has not ended yet. */
  stopping = false;
  /** When each reasoning part started and ended streaming, in this tab. */
  readonly reasoningTimes = new Map<string, { start: number; end?: number }>();
  /** The current turn is watched live (sent from this tab), not replayed. */
  live = false;
  /**
   * The reasoning timings as the messages read them (`ReasoningTimes` in
   * `message-parts.tsx`): one object for the session's life, so the
   * context that carries it never changes while an answer streams.
   */
  readonly reasoning = {
    times: this.reasoningTimes,
    measuring: () => this.live,
  };
  /** When this tab last saw a turn end (ms), to tell its own run from others'. */
  endedAt = 0;
  /** What ended then was a summary ("Compact now"), not an answer. */
  endedSummary = false;
  /** While "Compact now" is asked for and its run is not attached yet. */
  private compactStarting: Promise<unknown> | null = null;
  /** The summary this tab asked for (`compact`), by its run. */
  private summaryRunId: string | null = null;
  /** The connection was lost while a summary was followed: the queue waits. */
  private connectionLost = false;
  private compactedListeners = new Set<(outcome: "done" | "failed") => void>();
  private sentEdit: SentEdit | null = null;
  /** The user message sent last, until the server starts its turn. */
  private unsentId: string | null = null;
  /**
   * Messages that came with another version of the conversation (a switch,
   * a refused edit taken back) or joined above its end: history, never a
   * scroll anchor. Replaced, never changed.
   */
  private switchedIn: ReadonlySet<string> = new Set();

  /**
   * While the session holds only the conversation's end: the id of the
   * first message it holds (the earlier ones are not here yet). Null once
   * it holds everything. Never keep such messages as the chat's body.
   */
  partialHead: string | null;

  constructor(id: string, init: ChatSessionInit, events: ChatSessionEvents) {
    this.id = id;
    this.partialHead = (init.partial && init.messages[0]?.id) || null;
    this.runId = init.runId;
    this.model = init.model;
    this.effort = init.effort;
    const transport = createChatTransport({
      selection: () => ({ model: this.model, effort: this.effort }),
      runId: () => this.runId,
      continues: () => continuesMessage(this.chat.messages),
      editOf: (messageId) =>
        this.sentEdit?.id === messageId && !this.sentEdit.first
          ? this.sentEdit.editOf
          : undefined,
      sending: (messageId) => {
        this.unsentId = messageId;
        // Asked now, even if a refusal brought it back before.
        this.switchedIn = new Set(
          [...this.switchedIn].filter((id) => id !== messageId),
        );
      },
      setRunId: (runId) => {
        this.runId = runId;
        this.resumedRunId = runId;
        // The server took the message: an edit is a message like any other.
        this.sentEdit = null;
        this.unsentId = null;
      },
      connection: {
        retrying: (attempt, offline) =>
          this.connection.set(
            offline
              ? { status: "offline" }
              : { status: "reconnecting", attempt },
          ),
        recovered: () => this.connection.set({ status: "resumed" }),
      },
    });
    this.chat = new Chat<ChatUIMessage>({
      id,
      messages: init.messages,
      transport,
      generateId: () => crypto.randomUUID(),
      sendAutomaticallyWhen: readyToContinue,
      experimental_queue: true,
      onFinish: ({ message, isError }) => {
        this.takeBackEdit();
        this.stopping = false;
        // Lost before its first chunk, a summary has no row yet.
        this.endedSummary =
          isCompactionRow(message) ||
          (isError &&
            this.summaryRunId !== null &&
            this.summaryRunId === this.runId);
        if (this.endedSummary) {
          this.compactionEnded(message, isError);
        }
        this.endedAt = Date.now();
        if (this.connection.get().status !== "connected") {
          this.connection.set({ status: "connected" });
        }
        events.onTurnEnd(this, message);
      },
    });
  }

  /** A turn starts from this tab: watch it live. */
  markLive() {
    this.live = true;
    this.refusedEdit.set(null);
  }

  /** Answer again; not while busy (that would drop the queue). */
  regenerate(messageId: string) {
    if (!this.busy) {
      this.markLive();
      this.chat.regenerate({ messageId }).catch(() => undefined);
    }
  }

  /** The model and effort the next turn uses. */
  select(model: ModelId, effort: Effort) {
    this.model = model;
    this.effort = effort;
  }

  /** Show these messages instead (the server's copy, or one taken back). */
  replaceMessages(messages: ChatUIMessage[]) {
    this.chat.messages = messages;
  }

  /**
   * Send new text for one of the chat's user messages: a new version of it
   * with the same files (the server keeps the old one as a sibling), then
   * an answer to it. Everything after the message leaves the list. If the
   * server refuses, the conversation comes back as it was and
   * `refusedEdit` holds the text.
   */
  async edit(id: string, editOf: string, text: string): Promise<void> {
    const before = this.chat.messages;
    const original = before.find((message) => message.id === editOf);
    if (original?.role !== "user") {
      return;
    }
    if (this.busy) {
      // An answer started since (another tab's): the text is not lost.
      this.refusedEdit.set({ messageId: editOf, text });
      return;
    }
    const files = original.parts.filter((part) => part.type === "file");
    this.chat.clearError();
    this.refusedEdit.set(null);
    this.sentEdit = {
      id,
      editOf,
      text,
      first: this.isUnsent(editOf),
      before,
      partialHead: this.partialHead,
      unsentId: this.unsentId,
    };
    if (this.partialHead === editOf) {
      // Still the end only: the new version is its first message now.
      this.partialHead = id;
    }
    await this.chat.sendMessage({
      messageId: editOf,
      id,
      role: "user",
      parts: text ? [...files, { type: "text", text }] : files,
      metadata: { sentAt: Date.now() },
    });
  }

  /**
   * The server never got the message: it was refused, or stopped on its
   * way. It is the last one then; nothing answers it.
   */
  private isUnsent(messageId: string): boolean {
    return (
      this.unsentId === messageId && this.chat.messages.at(-1)?.id === messageId
    );
  }

  /** Close the editor of a refused edit; its error goes with it. */
  dismissRefusedEdit() {
    const refused = this.refusedEdit.get();
    if (!refused) {
      return;
    }
    this.refusedEdit.set(null);
    // A message still not sent keeps an error, and the retry under it.
    const last = this.chat.messages.at(-1);
    if (!(last && this.isUnsent(last.id))) {
      this.chat.clearError();
    }
  }

  /**
   * The request ended. An edit the server never started (refused, or
   * stopped on its way) is taken back.
   */
  private takeBackEdit() {
    const edit = this.sentEdit;
    this.sentEdit = null;
    if (!edit) {
      return;
    }
    this.unsentId = edit.unsentId;
    this.partialHead = edit.partialHead;
    this.noteHistory(edit.before);
    this.chat.messages = edit.before;
    this.refusedEdit.set({ messageId: edit.editOf, text: edit.text });
  }

  /**
   * `next` replaces what is shown: note what is history in it. All that is
   * new in another version; else only what joins above (a message added at
   * the end was asked just now, maybe on another device).
   */
  private noteHistory(next: readonly ChatUIMessage[]) {
    const shown = new Set(this.chat.messages.map((message) => message.id));
    const ids = next.map((message) => message.id);
    const kept = new Set(ids);
    const switched = [...shown].some((id) => !kept.has(id));
    const end = switched ? ids.length : ids.findIndex((id) => shown.has(id));
    const history = ids.slice(0, Math.max(end, 0));
    if (history.some((id) => !shown.has(id))) {
      this.switchedIn = new Set([
        ...this.switchedIn,
        ...history.filter((id) => !shown.has(id)),
      ]);
    }
  }

  /**
   * The messages that came as history (`switchedIn`). Like `holdsAll`, pure in
   * `messages` for a render: they change whenever this does.
   */
  switchedInWith(_messages: readonly ChatUIMessage[]): ReadonlySet<string> {
    return this.switchedIn;
  }

  /** Show what `adoption` decided (it says whether that is everything). */
  adopt(next: Adoption) {
    this.noteHistory(next.messages);
    const refused = this.refusedEdit.get();
    if (refused && !next.messages.some(({ id }) => id === refused.messageId)) {
      // Another version took its message's place.
      this.dismissRefusedEdit();
    }
    this.partialHead = next.whole ? null : (next.messages[0]?.id ?? null);
    this.chat.messages = next.messages;
  }

  /**
   * Whether `messages` (what the screen shows) are the whole conversation.
   * Pure in its arguments' values: a render reads it with the messages it
   * shows, which change whenever this does.
   */
  holdsAll(messages: readonly ChatUIMessage[]): boolean {
    return this.partialHead === null || messages[0]?.id !== this.partialHead;
  }

  get busy(): boolean {
    return this.chat.status === "submitted" || this.chat.status === "streaming";
  }

  /** Attach to the run the server says is active (once per run). */
  resume(runId: string) {
    if (this.busy || this.resumedRunId === runId) {
      return;
    }
    this.runId = runId;
    this.resumedRunId = runId;
    this.live = false;
    const continued = continuedMessages(this.chat.messages);
    if (continued) {
      this.chat.messages = continued;
    }
    this.chat.resumeStream().catch(() => undefined);
  }

  /**
   * "Compact now", through the answer this tab shows last: start the run and
   * follow it like an answer. Resolves with why it was refused, or null.
   */
  compact(messageId: string): Promise<RequestErrorInfo | null> {
    const started = this.startCompaction(messageId);
    this.compactStarting = started;
    return started.finally(() => {
      this.compactStarting = null;
    });
  }

  /**
   * Run `send` once a summary just asked for has started, if any: the chat
   * is busy then, so the message waits in the queue instead of racing it.
   */
  afterCompactStart(send: () => void) {
    if (this.compactStarting) {
      this.compactStarting.then(send, send);
    } else {
      send();
    }
  }

  private async startCompaction(
    messageId: string,
  ): Promise<RequestErrorInfo | null> {
    let response: Response;
    try {
      response = await fetch(
        `/api/chat/${encodeURIComponent(this.id)}/compact`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId }),
        },
      );
    } catch {
      return { kind: "network", reason: "connectionLost" };
    }
    const body = await response.text().catch(() => "");
    if (!response.ok) {
      return parseRefusal(response.status, body);
    }
    try {
      const { runId } = JSON.parse(body) as { runId: string };
      this.summaryRunId = runId;
      this.connectionLost = false;
      this.resume(runId);
    } catch {
      // Cut off after it started: loading the chat again finds the run.
      return { kind: "network", reason: "connectionLost" };
    }
    // The chat says it is busy a few microtasks after it resumes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return null;
  }

  /** Called when a summary this tab followed ends (not when it is stopped). */
  onCompacted(listener: (outcome: "done" | "failed") => void) {
    this.compactedListeners.add(listener);
    return () => {
      this.compactedListeners.delete(listener);
    };
  }

  /**
   * The queue pauses when the connection is lost. Once the summary followed
   * then has ended (seen here, or the server's copy says no run is active),
   * send what waits in it.
   */
  sendAfterLoss() {
    if (!this.connectionLost) {
      return;
    }
    this.connectionLost = false;
    setTimeout(() => {
      const [waiting] = this.chat.experimental_queuedMessages;
      if (waiting && !this.busy) {
        this.live = true;
        this.chat
          .experimental_sendQueuedMessageNow(waiting.id)
          .catch(() => undefined);
      }
    }, 0);
  }

  /** Take the run's row away and keep what it left on the answer above. */
  private compactionEnded(row: ChatUIMessage, lost: boolean) {
    this.chat.messages = withoutCompactionRow(this.chat.messages, row.metadata);
    if (lost) {
      // Only the connection ended. Nothing to retry (a retry would answer
      // again): the next copy of the chat attaches to the run once more.
      this.resumedRunId = null;
      this.connectionLost = true;
      this.chat.clearError();
      return;
    }
    this.sendAfterLoss();
    const outcome =
      row.metadata?.compaction === "done" ? "done" : row.metadata?.status;
    if (outcome === "done" || outcome === "failed") {
      for (const listener of this.compactedListeners) {
        listener(outcome);
      }
    }
  }

  /**
   * Stop the answer: the server aborts the run and saves the partial
   * answer as stopped; this tab keeps reading until the run's stream ends,
   * so the final "stopped" state arrives the normal way.
   */
  async stop(): Promise<void> {
    this.stopping = true;
    this.connectionLost = false;
    try {
      const response = await fetch(
        `/api/chat/${encodeURIComponent(this.id)}/stop`,
        { method: "POST" },
      );
      if (!response.ok) {
        this.stopping = false;
      }
    } catch {
      this.stopping = false;
      // Offline: drop the connection at least; the run is stopped on the
      // server when the user retries, or it finishes on its own.
      await this.chat.stop();
    }
  }
}

/** Whether a run goes on writing this message, which has parts already. */
export function continuesMessage(messages: readonly ChatUIMessage[]): boolean {
  const last = messages.at(-1);
  return last?.role === "assistant" && last.parts.length > 0;
}

/**
 * The conversation as it is while a run continues its last message (after
 * an approval), or null when the run writes a new one. The stored copy
 * still holds the request; a run that goes on got its answer. A request
 * that was declined says so in the stream's first chunks.
 */
export function continuedMessages(
  messages: readonly ChatUIMessage[],
): ChatUIMessage[] | null {
  const last = messages.at(-1);
  if (!(last && continuesMessage(messages))) {
    return null;
  }
  const parts = last.parts.map((part) => {
    if ("approval" in part && part.state === "approval-requested") {
      return {
        ...part,
        state: "approval-responded",
        approval: { ...part.approval, approved: true },
      } as ChatUIMessage["parts"][number];
    }
    // The SDK starts a resumed message from nothing unless one of its parts
    // may still get its result. Questions the user answered may, and this
    // is how it knows; the stored message replaces it when the run ends.
    return isToolUIPart(part) &&
      part.type === `tool-${ASK_USER_TOOL}` &&
      part.state === "input-available"
      ? { ...part, providerExecuted: true }
      : part;
  });
  return [...messages.slice(0, -1), { ...last, parts }];
}

/** Whether a message holds a request or questions nobody has answered. */
function asks(message: ChatUIMessage): boolean {
  return message.parts.some(
    (part) =>
      isToolUIPart(part) &&
      (part.state === "approval-requested" ||
        (part.type === `tool-${ASK_USER_TOOL}` &&
          part.state === "input-available")),
  );
}

/** Whether the server's copy should replace what this tab shows. */
export function shouldAdopt(
  client: readonly ChatUIMessage[],
  server: readonly ChatUIMessage[],
): boolean {
  if (client.length === 0) {
    return server.length > 0;
  }
  if (server.length < client.length) {
    // A stale server copy (a cached page) behind what this tab streamed.
    return !server.every((message, index) => client[index]?.id === message.id);
  }
  // The answer this tab just finished, still being saved on the server
  // (its stored copy says "streaming"): this tab is ahead.
  const serverLast = server.at(-1);
  const clientLast = client.at(-1);
  if (
    serverLast &&
    serverLast.id === clientLast?.id &&
    serverLast.metadata?.status === "streaming" &&
    clientLast.metadata?.status !== undefined &&
    clientLast.metadata.status !== "streaming"
  ) {
    return false;
  }
  if (server.length > client.length) {
    return true;
  }
  return server.some((message, index) => {
    const mine = client[index];
    return (
      mine?.id !== message.id ||
      mine.metadata?.status !== message.metadata?.status ||
      // Compacted elsewhere. Never undone, so a copy without it is older.
      (message.metadata?.compactedAfter && !mine.metadata?.compactedAfter) ||
      mine.parts.length !== message.parts.length ||
      // The user moved on from it, on another device: it no longer asks,
      // and its status still says it waits (`settleUnanswered`).
      (asks(mine) && !asks(message))
    );
  });
}

/** What a session shows after taking a copy (`adoption`). */
export interface Adoption {
  messages: ChatUIMessage[];
  /** `messages` are the whole conversation. */
  whole: boolean;
}

/**
 * What the session shows once the server's copy is in, or null to keep
 * what it has. Either side may hold the conversation's end only (a hard
 * load's seed): `clientWhole`, `serverWhole`.
 *
 * The whole conversation arriving for a session that holds its end is
 * added above it (what the session holds stays as it is: an answer this
 * tab streamed or a question it sent since is newer than any copy); the
 * result then follows the usual rule (`shouldAdopt`) against the copy. An
 * end-only copy never replaces a whole session: it can only be older.
 */
export function adoption(
  client: readonly ChatUIMessage[],
  clientWhole: boolean,
  server: readonly ChatUIMessage[],
  serverWhole: boolean,
): Adoption | null {
  if (!serverWhole) {
    return !clientWhole && shouldAdopt(client, server)
      ? { messages: [...server], whole: false }
      : null;
  }
  if (clientWhole) {
    return shouldAdopt(client, server)
      ? { messages: [...server], whole: true }
      : null;
  }
  const head = client[0];
  const at = head ? server.findIndex((message) => message.id === head.id) : -1;
  if (at < 0) {
    // What the session holds is not on the server's branch (switched
    // since): the server's copy.
    return { messages: [...server], whole: true };
  }
  const joined = [...server.slice(0, at), ...client];
  return {
    messages: shouldAdopt(joined, server) ? [...server] : joined,
    whole: true,
  };
}

export class ChatRegistry {
  private sessions = new Map<string, ChatSession>();

  constructor(private readonly events: ChatSessionEvents) {}

  get(id: string): ChatSession | undefined {
    return this.sessions.get(id);
  }

  getOrCreate(id: string, init: () => ChatSessionInit): ChatSession {
    let session = this.sessions.get(id);
    if (!session) {
      session = new ChatSession(id, init(), this.events);
      this.sessions.set(id, session);
    }
    return session;
  }

  /** Some answer is streaming in this tab. */
  anyBusy(): boolean {
    for (const session of this.sessions.values()) {
      if (session.busy) {
        return true;
      }
    }
    return false;
  }

  drop(id: string) {
    const session = this.sessions.get(id);
    if (session) {
      this.sessions.delete(id);
      session.chat.stop().catch(() => undefined);
    }
  }
}

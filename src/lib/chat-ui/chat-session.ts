import { Chat } from "@ai-sdk/react";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import { readyToContinue } from "./auto-send";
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

class ConnectionStore {
  private state: ConnectionState = { status: "connected" };
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = (): ConnectionState => this.state;

  set(state: ConnectionState) {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export interface ChatSessionEvents {
  /** A turn this tab streamed ended (finished, stopped, failed, cut). */
  onTurnEnd(session: ChatSession, message: ChatUIMessage): void;
}

export interface ChatSessionInit {
  messages: ChatUIMessage[];
  runId: string | null;
  model: ModelId;
  effort: Effort;
}

export class ChatSession {
  readonly id: string;
  readonly chat: Chat<ChatUIMessage>;
  readonly connection = new ConnectionStore();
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
  /** When this tab last saw a turn end (ms), to tell its own run from others'. */
  endedAt = 0;
  /**
   * Edited user messages sent from this tab: the new message's id to the
   * id of the message it replaces, so a retry of a refused edit is sent as
   * the same edit.
   */
  readonly edits = new Map<string, string>();

  constructor(id: string, init: ChatSessionInit, events: ChatSessionEvents) {
    this.id = id;
    this.runId = init.runId;
    this.model = init.model;
    this.effort = init.effort;
    const transport = createChatTransport({
      selection: () => ({ model: this.model, effort: this.effort }),
      runId: () => this.runId,
      editOf: (messageId) => this.edits.get(messageId),
      setRunId: (runId) => {
        this.runId = runId;
        this.resumedRunId = runId;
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
      onFinish: ({ message }) => {
        this.stopping = false;
        this.endedAt = Date.now();
        if (this.connection.get().status !== "connected") {
          this.connection.set({ status: "connected" });
        }
        events.onTurnEnd(this, message);
      },
    });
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
    this.chat.resumeStream().catch(() => undefined);
  }

  /**
   * Stop the answer: the server aborts the run and saves the partial
   * answer as stopped; this tab keeps reading until the run's stream ends,
   * so the final "stopped" state arrives the normal way.
   */
  async stop(): Promise<void> {
    this.stopping = true;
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
      mine.parts.length !== message.parts.length
    );
  });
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

  drop(id: string) {
    const session = this.sessions.get(id);
    if (session) {
      this.sessions.delete(id);
      session.chat.stop().catch(() => undefined);
    }
  }
}

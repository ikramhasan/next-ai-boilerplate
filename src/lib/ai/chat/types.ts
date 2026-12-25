import type { UIMessage } from "ai";
import type { Messages } from "@/i18n/messages";
import type { Effort } from "@/lib/ai/models";
import type { ChatToolSchemas } from "@/lib/ai/tools/schemas";

/*
 * The chat's client-safe types: what the browser receives (streamed or
 * loaded) and renders. No server code; import freely from client
 * components.
 */

/** The error presets `ChatError` (src/components/ui/chat-error.tsx) has. */
export type ChatErrorKind =
  | "rate-limited"
  | "overloaded"
  | "refused"
  | "context-length"
  | "network"
  | "spend-limit"
  | "out-of-credits"
  | "paused"
  | "generic";

/** A turn's failure, safe to show. Raw provider errors never reach here. */
export interface ChatErrorInfo {
  kind: ChatErrorKind;
  /**
   * One English sentence, kept for API compatibility and old clients. The
   * UI never shows it: it says `chat.errors.<kind>` in the viewer's
   * language, so stored messages stay language-independent.
   */
  message: string;
  /** Seconds until a retry makes sense (rate limits). */
  retryAfter?: number;
}

/**
 * Why `POST /api/chat` (or a reconnect) was refused, finer than its code:
 * one sentence each, `chat.refusals.<reason>` in the messages. The response
 * carries it as `error.reason`; the client says it in the viewer's language.
 */
export type ChatRefusalReason = keyof Messages["chat"]["refusals"];

export type ChatMessageStatus =
  | "streaming"
  | "completed"
  | "stopped"
  | "failed"
  | "refused"
  | "awaiting-approval"
  /** Waiting for the user's answers to an `askUser` call. */
  | "awaiting-input";

/**
 * Token and cost totals of an assistant message. Field for field what
 * `MessageUsageData` in `src/components/ui/message-usage.tsx` takes, so
 * `<MessageUsage usage={metadata.usage}>` works as is.
 *
 * While streaming it grows after each model call the turn keeps; the final
 * value (sent with the turn's last chunks and stored) counts every billed
 * call, including a call the runtime re-ran after a crash.
 */
export interface ChatMessageUsage {
  /** The model that answered (the last call's, after any fallback). */
  model?: string;
  /** The model the user picked, when a different one answered. */
  requestedModel?: string;
  /** Input tokens billed at the full rate (not read from or written to the cache). */
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** All output tokens, reasoning included. */
  outputTokens: number;
  reasoningTokens: number;
  /** inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens. */
  totalTokens: number;
  /** US dollars. `null` when a call's price was unknown. */
  cost: number | null;
  currency: "USD";
  /** Exact cost in nano-dollars (null as `cost`). */
  costNanoUsd: number | null;
  /**
   * Credits charged for the answer, in micro-credits (the answer's calls,
   * not the title's, like `cost`). Older messages lack it.
   */
  creditMicros?: number;
  /** Wall time of the turn; set when it ends. */
  durationMs?: number;
  /** From the start of the turn to the first streamed token. */
  timeToFirstTokenMs?: number;
  /** Model requests the turn made (tool loops make several). */
  modelCalls: number;
  /**
   * Of `modelCalls`, those cut off (stop, crash) before the provider
   * reported usage: their input is counted when it was known, their
   * output is not. Anthropic bills them anyway.
   */
  interruptedCalls?: number;
  toolCalls: number;
  /**
   * Tokens in the context window after the turn's last model call: what
   * the next turn starts from. Older messages lack it.
   */
  contextTokens?: number;
}

/**
 * What a viewer who is not an admin gets of a message's usage: the credits
 * the answer used, and only what the chat needs to work (the composer's
 * context meter as a percentage, the "answered by another model" notice).
 * No tokens, cost, call counts or timings
 * (`src/lib/ai/chat/usage-visibility.ts`).
 */
export interface ChatMessageVisibleUsage {
  /** Credits charged for the answer, in micro-credits. */
  creditMicros?: number;
  /**
   * How full the answering model's context window is after the turn, as a
   * whole percentage (1-99 while not full, 100 when full, 0 when empty).
   */
  contextPercent?: number;
  model?: string;
  requestedModel?: string;
}

/** Whether `usage` is the full record (the viewer is an admin). */
export function isFullUsage(
  usage: ChatMessageUsage | ChatMessageVisibleUsage | undefined,
): usage is ChatMessageUsage {
  return usage !== undefined && "totalTokens" in usage;
}

/** `UIMessage.metadata` of every chat message. */
export interface ChatMessageMetadata {
  /** The workflow run that wrote (or last continued) this message. */
  runId?: string;
  /** The model and effort the user picked for the turn. */
  requestedModel?: string;
  effort?: Effort;
  /** Set when the turn ends; absent while streaming. */
  status?: ChatMessageStatus;
  /**
   * When the user sent the message, or the answer ended (milliseconds since
   * 1970). Shown as "5 minutes ago". Stored with answers only: `loadChat`
   * fills in the rest from the row's `created_at`. Until then a message this
   * tab sent has the browser's time of pressing Send, also while it queues.
   */
  sentAt?: number;
  /** The last model call's finish reason ("stop", "tool-calls", "length", ...). */
  finishReason?: string;
  /**
   * Stored and streamed in full; an admin viewer gets it all, everyone
   * else only `ChatMessageVisibleUsage` (check with `isFullUsage`).
   */
  usage?: ChatMessageUsage | ChatMessageVisibleUsage;
  /**
   * How long each reasoning part took to stream, in milliseconds, in the
   * order of the message's reasoning parts (null: not known). Set when the
   * turn ends.
   */
  reasoningMs?: (number | null)[];
  /** Present when status is "failed" or "refused". */
  error?: ChatErrorInfo;
  /**
   * The conversation before this answer's user message was summarized for
   * the model (`src/lib/ai/chat/compaction.ts`): `running` while the
   * summary is written, `done` once the answer starts from it, `skipped`
   * when none came back (the answer read the whole history).
   */
  compaction?: "running" | "done" | "skipped";
  /**
   * The user had the conversation summarized for the model through this
   * answer ("Compact now", `compact-now.ts`): the divider comes after it.
   */
  compactedAfter?: true;
  /**
   * On the row a "Compact now" run streams, never stored: the answer the
   * summary goes through.
   */
  summaryOf?: string;
  /**
   * A copy made when the chat was branched off (`branch-chat.ts`): its run
   * and what it cost belong to the original.
   */
  branched?: true;
}

/**
 * What a viewer of a shared chat gets of a message's metadata: only what a
 * read-only rendering needs. No usage of any kind (not even credits), no
 * run id, no model or effort, and no error (its kind and sentence are about
 * the owner's account): see `sharedMetadata` in `usage-visibility.ts`.
 */
export interface SharedMessageMetadata {
  status?: ChatMessageStatus;
  finishReason?: string;
  reasoningMs?: (number | null)[];
}

/**
 * Why an answer that ended without an error is not finished: `length` (it
 * reached `max_tokens` or the end of the context window) or `paused` (it
 * reached `MAX_STEPS_PER_RUN` or a timeout with work still to do). Null
 * for a finished answer, and for every status that says so itself.
 */
export function cutShortOf(
  metadata: Pick<ChatMessageMetadata, "status" | "finishReason"> | undefined,
): "length" | "paused" | null {
  const reason = metadata?.finishReason;
  if (metadata?.status !== "completed" || !reason || reason === "stop") {
    return null;
  }
  return reason === "length" ? "length" : "paused";
}

/**
 * Custom `data-*` parts. The chat streams none; they are written by the
 * server into stored messages.
 *
 * - `data-memory`: the snapshot of the user's saved memories, first part of
 *   a user message (`src/lib/memory/snapshot.ts`). The model reads its text
 *   (`history.ts`); the UI renders nothing of it.
 */
export type ChatDataParts = {
  memory: { text: string };
};

export type ChatUIMessage = UIMessage<
  ChatMessageMetadata,
  ChatDataParts,
  ChatToolSchemas
>;

export type ChatUIMessagePart = ChatUIMessage["parts"][number];

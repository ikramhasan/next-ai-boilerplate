import type { ModelMessage } from "ai";
import {
  COMPACT_NOW_MIN_TOKENS,
  COMPACTION_MAX_WINDOW_SHARE,
  COMPACTION_RETRY_GROWTH_TOKENS,
  COMPACTION_THRESHOLD_TOKENS,
} from "@/lib/ai/limits";
import { MODELS, type ModelId } from "@/lib/ai/models";
import { isRatableStatus } from "@/lib/feedback/types";
import {
  type ChatMessageMetadata,
  type ChatUIMessage,
  isFullUsage,
} from "./types";
import { contextFillOf } from "./usage-visibility";

/*
 * Compaction: when a conversation grows past `COMPACTION_THRESHOLD_TOKENS`,
 * a turn first has Claude summarize every message before its user message
 * (Anthropic's on-demand compaction, beta `compact-2026-09-04`). The signed
 * block comes back as one text part (`@ai-sdk/anthropic` marks it with
 * `providerOptions.anthropic.type: "compaction"`) and is stored in
 * `chat_compaction`, keyed to that user message.
 *
 * From then on the model's history on that branch starts with the block
 * (an assistant message of its own, first in `messages`), followed by the
 * user message and everything after it, exactly as stored: the API puts
 * the summary where the summarized messages were. The stored messages are
 * never changed and the chat still shows them all; regenerations,
 * approvals and answers on that branch replay from the block too.
 *
 * Decided once per turn by `startChatTurn` (`compactionDue`), never inside
 * the workflow; the call runs in a step (`compactConversation`,
 * `compaction-run.ts`). Pure: the workflow imports it.
 *
 * The user can also ask for one ("Compact now", `compact-now.ts`): a run of
 * its own, with no message. Its summary is keyed to the chat's latest answer
 * and covers everything through it, so the branch continues with the block
 * and the next user message.
 */

/** A summary that replaces the messages before it for the model. */
export interface CompactionBlock {
  /**
   * The user message whose turn made it (it covers everything before), or
   * the answer it was asked for at (it covers that one too).
   */
  messageId: string;
  summary: string;
  /** Anthropic's signature: the block goes back exactly as it came. */
  signature: string;
}

/**
 * What a turn does about compaction (`ChatTurnInput.compaction`): `new`
 * summarizes every message before the turn's user message first; `kept`
 * says its history already starts from that message's summary (a
 * regeneration), so the answer says it was compacted too.
 */
export interface TurnCompaction {
  mode: "new" | "kept";
  /** The turn's user message. */
  messageId: string;
  /**
   * `new` only: the conversation's prompt cache is probably still alive
   * (its last answer was saved within `PROMPT_CACHE_WARM_MS`), so the
   * summary call reads it. Absent: it does not cache the conversation.
   */
  warmCache?: boolean;
}

/** The context size at which a turn on `modelId` compacts first. */
export function compactionThreshold(modelId: ModelId): number {
  return Math.min(
    COMPACTION_THRESHOLD_TOKENS,
    Math.floor(MODELS[modelId].contextWindow * COMPACTION_MAX_WINDOW_SHARE),
  );
}

/** A rough token count of a user's text (about 3 characters a token). */
function estimateTextTokens(message: ChatUIMessage): number {
  let chars = 0;
  for (const part of message.parts) {
    if (part.type === "text") {
      chars += part.text.length;
    }
  }
  return Math.ceil(chars / 3);
}

/**
 * Whether a turn whose history (from its last summary, if any) is
 * `history`, ending with the turn's user message, should compact first:
 * the context the latest answer left, plus the new message, reaches the
 * model's threshold. An answer that does not say (older messages) never
 * triggers it. After an attempt that came back without a summary
 * (`compaction: "skipped"` on its answer), the next one waits until the
 * context has grown `COMPACTION_RETRY_GROWTH_TOKENS` past that answer's.
 */
export function compactionDue(
  history: readonly ChatUIMessage[],
  modelId: ModelId,
): boolean {
  const last = history.at(-1);
  if (last?.role !== "user") {
    return false;
  }
  const earlier = history.slice(0, -1);
  const contextTokens = latestContextTokens(earlier);
  if (contextTokens === undefined) {
    return false;
  }
  const size = contextTokens + estimateTextTokens(last);
  if (size < compactionThreshold(modelId)) {
    return false;
  }
  const failed = earlier.findLast(
    (message) => message.metadata?.compaction === "skipped",
  );
  if (!failed) {
    return true;
  }
  const failedAt = latestContextTokens([failed]) ?? 0;
  return size - failedAt >= COMPACTION_RETRY_GROWTH_TOKENS;
}

/**
 * Whether "Compact now" makes sense at `last`, the chat's latest message: an
 * answer that ended with something said (none that failed, still waits for
 * the user or is being written), that no summary covers yet, with enough
 * context behind it. The browser asks with what the viewer may see (a
 * percentage), the server with the stored figures: both round the same way,
 * so they agree.
 */
export function canCompactAfter(
  last: Pick<ChatUIMessage, "role" | "metadata"> | undefined,
): boolean {
  const metadata = last?.metadata;
  if (
    last?.role !== "assistant" ||
    !isRatableStatus(metadata?.status) ||
    metadata?.compactedAfter
  ) {
    return false;
  }
  const fill = contextFillOf(metadata ?? {});
  return (
    fill !== undefined &&
    (fill.percent * fill.window) / 100 >= COMPACT_NOW_MIN_TOKENS
  );
}

const COMPACTION_ROW = "compaction:";

/**
 * The id under which a "Compact now" run streams (`stream.ts`). It writes no
 * message: this row is only what the chat shows while the summary is
 * written, and is never stored.
 */
export function compactionRowId(runId: string): string {
  return `${COMPACTION_ROW}${runId}`;
}

export function isCompactionRow(message: { id: string } | undefined): boolean {
  return message?.id.startsWith(COMPACTION_ROW) ?? false;
}

/**
 * The messages once a "Compact now" run ended: without its row, and the
 * answer it went through with what the run left on it, as the server stored
 * it (`compact-now-store.ts`). That answer may not be here: the user can
 * switch to another version of the conversation meanwhile.
 */
export function withoutCompactionRow(
  messages: readonly ChatUIMessage[],
  end: ChatMessageMetadata | undefined,
): ChatUIMessage[] {
  const left: ChatMessageMetadata = {
    ...(end?.usage ? { usage: end.usage } : {}),
    ...(end?.compaction === "done" ? { compactedAfter: true } : {}),
  };
  return messages
    .filter((message) => !isCompactionRow(message))
    .map((message) =>
      message.id === end?.summaryOf
        ? { ...message, metadata: { ...message.metadata, ...left } }
        : message,
    );
}

/** The context the latest answer that says so left behind. */
function latestContextTokens(
  messages: readonly ChatUIMessage[],
): number | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const usage = messages[index]?.metadata?.usage;
    if (isFullUsage(usage) && usage.contextTokens !== undefined) {
      return usage.contextTokens;
    }
  }
  return undefined;
}

/**
 * The part of `history` the model reads after `compaction`: from its user
 * message on, or what follows its answer (`CompactionBlock.messageId`). The
 * whole history when the summary is not on it.
 */
export function afterCompaction<T extends { id: string; role: string }>(
  history: readonly T[],
  compaction: Pick<CompactionBlock, "messageId"> | null,
): T[] {
  if (!compaction) {
    return [...history];
  }
  const index = history.findIndex(
    (message) => message.id === compaction.messageId,
  );
  if (index === -1) {
    return [...history];
  }
  return history.slice(
    history[index]?.role === "assistant" ? index + 1 : index,
  );
}

/**
 * The block as the model reads it: an assistant message of its own, first
 * in `messages`, which `@ai-sdk/anthropic` sends as a `compaction` block
 * (adding the beta header).
 */
export function compactionMessage(block: CompactionBlock): ModelMessage {
  return {
    role: "assistant",
    content: [
      {
        type: "text",
        text: block.summary,
        providerOptions: {
          anthropic: { type: "compaction", signature: block.signature },
        },
      },
    ],
  };
}

/**
 * The summary in a compaction call's output: a text part the provider
 * marked as a signed compaction block. Null when none came back (a refusal,
 * a tool call instead, or a cut-off summary).
 */
export function compactionOf(
  content: readonly {
    type: string;
    text?: string;
    providerMetadata?: Record<string, Record<string, unknown> | undefined>;
  }[],
): { summary: string; signature: string } | null {
  for (const part of content) {
    const anthropic = part.providerMetadata?.anthropic;
    if (
      part.type === "text" &&
      anthropic?.type === "compaction" &&
      typeof anthropic.signature === "string" &&
      anthropic.signature.length > 0 &&
      typeof part.text === "string" &&
      part.text.length > 0
    ) {
      return { summary: part.text, signature: anthropic.signature };
    }
  }
  return null;
}

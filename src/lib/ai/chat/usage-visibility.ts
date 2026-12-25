import type { UIMessageChunk } from "ai";
import { currentModelId, MODELS } from "@/lib/ai/models";
import type {
  ChatErrorInfo,
  ChatMessageMetadata,
  ChatMessageVisibleUsage,
  ChatUIMessage,
  SharedMessageMetadata,
} from "./types";
import { isFullUsage } from "./types";

/*
 * Usage (tokens, cost, model-call counts, timings) is for admins only;
 * everyone else sees credits, never dollars or tokens.
 * Messages are stored and streamed with their full metadata; what leaves
 * the server for a viewer who is not an admin goes through here, at the
 * edge: the chat page and the chat JSON route (`redactMessages`), and every
 * stream response (`redactChunks`, one chunk out per chunk in, so the
 * reconnect indexes do not move).
 *
 * It is an allow-list: a field reaches such a viewer only if it is named
 * below, so a field added to the metadata later stays admin-only until
 * someone adds it here on purpose.
 *
 * Viewers of a shared chat (`src/lib/sharing/`) get a third, stricter
 * allow-list (`sharedMetadata`): what a read-only rendering needs, and no
 * usage at all.
 */

/** Who is looking: an admin sees everything, everyone else the minimum. */
export type UsageViewer = { showUsage: boolean };

/**
 * `tokens` as a whole percentage of `window`: 0 when empty, at least 1 when
 * anything is in it, at most 99 until it is full, so the figure never reads
 * "empty" or "full" when it is not.
 */
export function contextPercentOf(tokens: number, window: number): number {
  if (!(tokens > 0 && window > 0)) {
    return 0;
  }
  if (tokens >= window) {
    return 100;
  }
  return Math.min(99, Math.max(1, Math.round((tokens / window) * 100)));
}

/** The context window of the model that answered (else the one picked). */
function contextWindowOf(...candidates: unknown[]): number | undefined {
  const id = candidates.map(currentModelId).find((model) => model);
  return id ? MODELS[id].contextWindow : undefined;
}

/**
 * How full the context window is after an answer (a whole percentage, as
 * its viewer sees it) and that window's size. Undefined when unknown.
 */
export function contextFillOf(
  metadata: ChatMessageMetadata,
): { percent: number; window: number } | undefined {
  const { usage } = metadata;
  const window = contextWindowOf(
    usage?.model,
    usage?.requestedModel,
    metadata.requestedModel,
  );
  if (!usage || window === undefined) {
    return undefined;
  }
  if (!isFullUsage(usage)) {
    return usage.contextPercent === undefined
      ? undefined
      : { percent: usage.contextPercent, window };
  }
  return usage.contextTokens === undefined
    ? undefined
    : { percent: contextPercentOf(usage.contextTokens, window), window };
}

function visibleUsage(
  metadata: ChatMessageMetadata,
): ChatMessageVisibleUsage | undefined {
  const { usage } = metadata;
  if (!usage) {
    return undefined;
  }
  const visible: ChatMessageVisibleUsage = {};
  // What the answer cost the user, in credits (never dollars or tokens).
  if (typeof usage.creditMicros === "number") {
    visible.creditMicros = usage.creditMicros;
  }
  // The composer's context meter: how full the context window is, as a
  // percentage only (no token counts leave for this viewer).
  const fill = contextFillOf(metadata);
  if (fill) {
    visible.contextPercent = fill.percent;
  }
  // The "answered by another model" notice.
  if (typeof usage.model === "string") {
    visible.model = usage.model;
  }
  if (typeof usage.requestedModel === "string") {
    visible.requestedModel = usage.requestedModel;
  }
  return Object.keys(visible).length > 0 ? visible : undefined;
}

function visibleError(error: ChatErrorInfo): ChatErrorInfo {
  const visible: ChatErrorInfo = { kind: error.kind, message: error.message };
  if (typeof error.retryAfter === "number") {
    visible.retryAfter = error.retryAfter;
  }
  return visible;
}

/** The metadata a viewer who is not an admin may see. Pure. */
export function redactMetadata(
  metadata: ChatMessageMetadata,
): ChatMessageMetadata {
  const visible: ChatMessageMetadata = {};
  if (metadata.runId !== undefined) {
    visible.runId = metadata.runId;
  }
  if (metadata.requestedModel !== undefined) {
    visible.requestedModel = metadata.requestedModel;
  }
  if (metadata.effort !== undefined) {
    visible.effort = metadata.effort;
  }
  if (metadata.status !== undefined) {
    visible.status = metadata.status;
  }
  if (metadata.sentAt !== undefined) {
    visible.sentAt = metadata.sentAt;
  }
  if (metadata.finishReason !== undefined) {
    visible.finishReason = metadata.finishReason;
  }
  // How long each reasoning block streamed ("Thought for 4s"): part of the
  // answer as shown, not usage.
  if (Array.isArray(metadata.reasoningMs)) {
    visible.reasoningMs = metadata.reasoningMs;
  }
  if (metadata.error) {
    visible.error = visibleError(metadata.error);
  }
  // "Compacting conversation", then the divider: part of the chat as shown.
  if (
    metadata.compaction === "running" ||
    metadata.compaction === "done" ||
    metadata.compaction === "skipped"
  ) {
    visible.compaction = metadata.compaction;
  }
  if (metadata.summaryOf !== undefined) {
    visible.summaryOf = metadata.summaryOf;
  }
  if (metadata.compactedAfter === true) {
    visible.compactedAfter = true;
  }
  if (metadata.branched === true) {
    visible.branched = true;
  }
  const usage = visibleUsage(metadata);
  if (usage) {
    visible.usage = usage;
  }
  return visible;
}

/**
 * The metadata a viewer of a shared chat may see (anyone the owner shared
 * it with, or anyone with a public link). Pure. No usage of any kind (not
 * even credits or the context percentage), no run id, no model or effort,
 * and no error: its kind and sentence are about the owner's account (out
 * of credits, a rate limit). Only the status (a failed answer
 * says just that it failed), the finish reason and the reasoning times
 * ("Thought for 4s").
 */
export function sharedMetadata(
  metadata: ChatMessageMetadata,
): SharedMessageMetadata {
  const visible: SharedMessageMetadata = {};
  if (typeof metadata.status === "string") {
    visible.status = metadata.status;
  }
  if (typeof metadata.finishReason === "string") {
    visible.finishReason = metadata.finishReason;
  }
  if (Array.isArray(metadata.reasoningMs)) {
    visible.reasoningMs = metadata.reasoningMs.map((ms) =>
      typeof ms === "number" && Number.isFinite(ms) ? ms : null,
    );
  }
  return visible;
}

/** A message as `viewer` may see it. */
export function redactMessage(
  message: ChatUIMessage,
  viewer: UsageViewer,
): ChatUIMessage {
  if (viewer.showUsage || !message.metadata) {
    return message;
  }
  return { ...message, metadata: redactMetadata(message.metadata) };
}

/** One UI chunk as a viewer who is not an admin may see it. Pure. */
export function redactChunk(chunk: UIMessageChunk): UIMessageChunk {
  if (
    "messageMetadata" in chunk &&
    chunk.messageMetadata !== undefined &&
    chunk.messageMetadata !== null
  ) {
    return {
      ...chunk,
      messageMetadata: redactMetadata(
        chunk.messageMetadata as ChatMessageMetadata,
      ),
    } as UIMessageChunk;
  }
  return chunk;
}

/** The stream stage: identity for admins, `redactChunk` for everyone else. */
export function redactChunks(
  viewer: UsageViewer,
): TransformStream<UIMessageChunk, UIMessageChunk> {
  return new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(viewer.showUsage ? chunk : redactChunk(chunk));
    },
  });
}

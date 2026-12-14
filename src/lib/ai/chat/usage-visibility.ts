import type { UIMessageChunk } from "ai";
import type {
  ChatErrorInfo,
  ChatMessageMetadata,
  ChatMessageVisibleUsage,
  ChatUIMessage,
} from "./types";

/*
 * Usage (tokens, cost, model-call counts, timings) is for admins only.
 * Messages are stored and streamed with their full metadata; what leaves
 * the server for a viewer who is not an admin goes through here, at the
 * edge: the chat page and the chat JSON route (`redactMessages`), and every
 * stream response (`redactChunks`, one chunk out per chunk in, so the
 * reconnect indexes do not move).
 *
 * It is an allow-list: a field reaches such a viewer only if it is named
 * below, so a field added to the metadata later stays admin-only until
 * someone adds it here on purpose.
 */

/** Who is looking: an admin sees everything, everyone else the minimum. */
export type UsageViewer = { showUsage: boolean };

function visibleUsage(
  usage: ChatMessageMetadata["usage"],
): ChatMessageVisibleUsage | undefined {
  if (!usage) {
    return undefined;
  }
  const visible: ChatMessageVisibleUsage = {};
  // The composer's context meter: how full the context window is.
  if (typeof usage.contextTokens === "number") {
    visible.contextTokens = usage.contextTokens;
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
  const usage = visibleUsage(metadata.usage);
  if (usage) {
    visible.usage = usage;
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

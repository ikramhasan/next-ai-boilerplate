import {
  createModelCallToUIChunkTransform,
  type ModelCallStreamPart,
  normalizeUIMessageStreamParts,
} from "@ai-sdk/workflow";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import { compactionRowId } from "./compaction";
import { mapChatError, publicError } from "./errors";
import {
  addUsage,
  type CallUsage,
  contextTokensOf,
  emptyUsage,
  type RunEnd,
  toMessageUsage,
  type UsageSums,
} from "./metadata";
import type {
  ChatErrorInfo,
  ChatMessageMetadata,
  ChatUIMessage,
} from "./types";

/*
 * The one pipeline from a run's raw durable stream to UI message chunks.
 * The POST route, the reconnect route and the step that saves the message
 * all use it, so they all see the same chunks at the same indexes:
 *
 *   raw ModelCallStreamPart (workflow storage, read from index 0)
 *     -> callUsageParts   raw -> raw: after each `model-call-end`, a
 *                         `custom` part with that call's usage
 *     -> createModelCallToUIChunkTransform (the SDK: attempts, resets,
 *                         write ids; errors become JSON for `decorate`)
 *     -> decorate         UI -> UI, exactly one chunk out per chunk in:
 *                         message id and metadata on `start`, usage
 *                         `custom` -> `message-metadata`, run end ->
 *                         `message-metadata`, compaction state ->
 *                         `message-metadata`, `error` -> `message-metadata`
 *     -> skip(startIndex) the client's resume cursor, applied last so the
 *                         indexes are the ones the client counted
 *
 * Every stage is deterministic, and every stage after the SDK's maps one
 * chunk to one chunk: otherwise reconnect indexes would drift.
 *
 * Errors are delivered as metadata (`status: "failed"`, `error`), not as
 * `error` chunks: an `error` chunk ends `useChat`'s stream before the run's
 * final metadata arrives, and the stored message would differ from the
 * live one.
 */

const CALL_USAGE_KIND = "app.call-usage";
export const RUN_END_KIND = "app.run-end";
/** How the turn's compaction goes (`compactConversation`). */
export const COMPACTION_KIND = "app.compaction";

/** The end of a "Compact now" run: its row's last metadata (`compact-now.ts`). */
export const COMPACTED_KIND = "app.compacted";

export type CompactionState = NonNullable<ChatMessageMetadata["compaction"]>;

const COMPACTION_STATES: ReadonlySet<string> = new Set<CompactionState>([
  "running",
  "done",
  "skipped",
]);

/** The per-message facts the pipeline stamps on the stream. */
export interface StreamDecoration {
  runId: string;
  messageId: string;
  requestedModel: string;
  effort: string;
  /**
   * Usage of earlier runs of the same message (an approval continuation
   * adds to the run that asked for approval).
   */
  base: UsageSums | null;
  /**
   * A "Compact now" run: it writes no message, and streams as a row of its
   * own (`compactionRowId`).
   */
  compacting?: boolean;
}

type AppCustomChunk = {
  type: "custom";
  kind?: string;
  providerMetadata?: { app?: unknown };
};

function asCustom(chunk: UIMessageChunk): AppCustomChunk | null {
  return (chunk as { type: string }).type === "custom"
    ? (chunk as unknown as AppCustomChunk)
    : null;
}

type ModelCallEnd = Extract<ModelCallStreamPart, { type: "model-call-end" }>;

function readAppMetadata(part: ModelCallEnd): Record<string, unknown> {
  const app = part.providerMetadata?.app;
  return typeof app === "object" && app !== null && !Array.isArray(app)
    ? (app as Record<string, unknown>)
    : {};
}

function numberOr<T>(value: unknown, fallback: T): number | T {
  return typeof value === "number" ? value : fallback;
}

function callUsageOf(part: ModelCallEnd, servedModel?: string): CallUsage {
  const app = readAppMetadata(part);
  const { usage } = part;
  return {
    servedModel:
      typeof app.servedModelId === "string" ? app.servedModelId : servedModel,
    inputNoCacheTokens: usage.inputTokenDetails?.noCacheTokens ?? 0,
    cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens ?? 0,
    costNanoUsd: numberOr(app.costNanoUsd, null),
    creditMicros: numberOr(app.creditMicros, undefined),
    timeToFirstTokenMs: numberOr(app.timeToFirstTokenMs, undefined),
    finishReason: part.finishReason,
  };
}

/** Raw stage: a usage part after each completed model call. */
function callUsageParts(): TransformStream<
  ModelCallStreamPart,
  ModelCallStreamPart
> {
  const servedModelByAttempt = new Map<string, string | undefined>();
  return new TransformStream({
    transform(part, controller) {
      controller.enqueue(part);
      if (part.type === "model-call-response-metadata" && part.attemptId) {
        servedModelByAttempt.set(part.attemptId, part.modelId);
      }
      if (part.type !== "model-call-end") {
        return;
      }
      const usage = callUsageOf(
        part,
        servedModelByAttempt.get(part.attemptId ?? ""),
      );
      controller.enqueue({
        type: "custom",
        kind: CALL_USAGE_KIND,
        attemptId: part.attemptId,
        providerMetadata: { app: JSON.parse(JSON.stringify(usage)) },
      } as unknown as ModelCallStreamPart);
    },
  });
}

function readErrorText(errorText: string): ChatErrorInfo {
  try {
    const parsed = JSON.parse(errorText) as Partial<ChatErrorInfo>;
    if (typeof parsed.kind === "string" && typeof parsed.message === "string") {
      return parsed as ChatErrorInfo;
    }
  } catch {
    // Not ours: fall through.
  }
  return publicError(mapChatError(errorText));
}

/** What the first chunk says of the message: its id and first metadata. */
function startOf(decoration: StreamDecoration): {
  messageId: string;
  messageMetadata: ChatMessageMetadata;
} {
  const { runId } = decoration;
  if (decoration.compacting) {
    return {
      messageId: compactionRowId(runId),
      messageMetadata: {
        runId,
        status: "streaming",
        compaction: "running",
        summaryOf: decoration.messageId,
      },
    };
  }
  return {
    messageId: decoration.messageId,
    messageMetadata: {
      runId,
      requestedModel: decoration.requestedModel,
      effort: decoration.effort as ChatMessageMetadata["effort"],
      status: "streaming",
    },
  };
}

/** The metadata a compaction state adds to its answer. */
function compactionMetadata(app: unknown): ChatMessageMetadata {
  const state = (app as { state?: unknown } | undefined)?.state;
  return typeof state === "string" && COMPACTION_STATES.has(state)
    ? { compaction: state as CompactionState }
    : {};
}

/** UI stage: stamps ids and turns our custom chunks into metadata. 1:1. */
function decorate(
  decoration: StreamDecoration,
): TransformStream<UIMessageChunk, UIMessageChunk> {
  // Usage of finished agent steps, and of the step in progress (a
  // `reset-step` discards the latter: that execution was abandoned).
  let finished = emptyUsage();
  let current: CallUsage | null = null;
  // The context meter follows the latest call, not the sums.
  let lastFinishedCall: CallUsage | null = null;
  let servedModel: string | undefined;
  // Tool results streamed so far (the final count comes from the run).
  const toolResults = new Set<string>();
  const live = (): ChatMessageMetadata => {
    const sums = addUsage(
      addUsage(decoration.base ?? emptyUsage(), finished),
      current,
    );
    sums.toolCalls += toolResults.size;
    const latest = current ?? lastFinishedCall;
    return {
      usage: toMessageUsage(
        sums,
        { servedModel, requestedModel: decoration.requestedModel },
        latest ? contextTokensOf(latest) : undefined,
      ),
    };
  };
  return new TransformStream({
    transform(chunk, controller) {
      switch (chunk.type) {
        case "start":
          controller.enqueue({ ...chunk, ...startOf(decoration) });
          return;
        case "finish-step":
          finished = addUsage(finished, current);
          lastFinishedCall = current ?? lastFinishedCall;
          current = null;
          controller.enqueue(chunk);
          return;
        case "reset-step":
          current = null;
          controller.enqueue(chunk);
          return;
        case "tool-output-available":
        case "tool-output-error":
          toolResults.add(chunk.toolCallId);
          controller.enqueue(chunk);
          return;
        case "error":
          controller.enqueue({
            type: "message-metadata",
            messageMetadata: {
              status: "failed",
              error: readErrorText(chunk.errorText),
            } satisfies ChatMessageMetadata,
          });
          return;
        default:
          break;
      }
      const custom = asCustom(chunk);
      if (custom?.kind === CALL_USAGE_KIND) {
        current = (custom.providerMetadata?.app ?? null) as CallUsage | null;
        servedModel = current?.servedModel ?? servedModel;
        controller.enqueue({
          type: "message-metadata",
          messageMetadata: live(),
        });
        return;
      }
      if (custom?.kind === COMPACTION_KIND) {
        controller.enqueue({
          type: "message-metadata",
          messageMetadata: compactionMetadata(custom.providerMetadata?.app),
        });
        return;
      }
      if (custom?.kind === COMPACTED_KIND) {
        controller.enqueue({
          type: "message-metadata",
          messageMetadata: custom.providerMetadata?.app as ChatMessageMetadata,
        });
        return;
      }
      if (custom?.kind === RUN_END_KIND) {
        controller.enqueue({
          type: "message-metadata",
          messageMetadata: runEndMetadata(
            custom.providerMetadata?.app as RunEnd,
            decoration,
            servedModel,
          ),
        });
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

/** The final metadata a run writes when it ends. */
function runEndMetadata(
  end: RunEnd,
  decoration: StreamDecoration,
  servedModel: string | undefined,
): ChatMessageMetadata {
  const sums = addUsage(decoration.base ?? emptyUsage(), end.usage);
  const metadata: ChatMessageMetadata = {
    status: end.status,
    usage: toMessageUsage(
      sums,
      {
        servedModel: end.servedModel ?? servedModel,
        requestedModel: decoration.requestedModel,
      },
      end.contextTokens,
    ),
  };
  if (end.finishedAt !== undefined) {
    metadata.sentAt = end.finishedAt;
  }
  if (end.reasoningMs) {
    metadata.reasoningMs = end.reasoningMs;
  }
  if (end.finishReason) {
    metadata.finishReason = end.finishReason;
  }
  if (end.error) {
    metadata.error = end.error;
  }
  return metadata;
}

function skip<T>(count: number): TransformStream<T, T> {
  let index = 0;
  return new TransformStream({
    transform(chunk, controller) {
      if (index++ >= count) {
        controller.enqueue(chunk);
      }
    },
  });
}

/** Raw run stream (from index 0) -> the UI chunks a client should get. */
export function toUIChunkStream(
  raw: ReadableStream<ModelCallStreamPart>,
  decoration: StreamDecoration,
  startIndex = 0,
): ReadableStream<UIMessageChunk> {
  return raw
    .pipeThrough(callUsageParts())
    .pipeThrough(
      createModelCallToUIChunkTransform({
        // Becomes metadata in `decorate`; raw provider errors stay here.
        onError: (error) => JSON.stringify(publicError(mapChatError(error))),
      }),
    )
    .pipeThrough(decorate(decoration))
    .pipeThrough(skip(startIndex));
}

/**
 * The finished message exactly as a client assembles it: the same pipeline,
 * the transport's framing normaliser, then the SDK's UI message reader.
 * `continueFrom` is the stored message an approval run continues.
 */
export async function assembleMessage(
  raw: ReadableStream<ModelCallStreamPart>,
  decoration: StreamDecoration,
  continueFrom?: ChatUIMessage,
): Promise<ChatUIMessage | undefined> {
  const chunks = toUIChunkStream(raw, decoration);
  const normalized = normalizeUIMessageStreamParts(
    chunks as unknown as AsyncIterable<UIMessageChunk>,
  );
  const stream = new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      const { done, value } = await normalized.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
  });
  let message: ChatUIMessage | undefined;
  for await (const next of readUIMessageStream<ChatUIMessage>({
    stream,
    message: continueFrom ? structuredClone(continueFrom) : undefined,
  })) {
    message = next;
  }
  return message;
}

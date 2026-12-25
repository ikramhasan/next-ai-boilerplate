import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { message, modelCall, run, toolCall } from "@/db/schema/chat";
import { eventId } from "./ids";
import { analyticsClient, track } from "./server";

/*
 * AI observability: one trace per answer (the run), one session per chat.
 * Built from our own ledger rows, not from an SDK integration: they hold
 * the exact cost, and know about calls that were stopped, re-run after a
 * crash or answered by another model. Figures only: no prompt, no output,
 * no tool input or output, no error text (AGENTS.md "Analytics").
 *
 * Called after a row became final, never awaited by the chat.
 */

const NANO = 1_000_000_000;
const usd = (nano: number | null) => (nano ?? 0) / NANO;

function quietly(work: () => Promise<void>): void {
  if (!analyticsClient()) {
    return;
  }
  work().catch((error: unknown) => {
    console.warn("[analytics] an AI event was not sent", String(error));
  });
}

type CallRow = typeof modelCall.$inferSelect;

/**
 * The `$ai_generation` of a finished or interrupted call. Pure.
 * @public Tested on its own (`ai.test.ts`).
 */
export function generationProperties(row: CallRow, chatId: string | null) {
  const inputNano =
    (row.costInputNoCacheNanoUsd ?? 0) +
    (row.costCacheReadNanoUsd ?? 0) +
    (row.costCacheWriteNanoUsd ?? 0);
  // What is only estimated (a stopped call's output, an unpriced model)
  // counts, and says so.
  const estimatedNano = row.estimatedCostNanoUsd ?? 0;
  return {
    $ai_trace_id: row.runId ?? row.callKey,
    $ai_session_id: chatId,
    $ai_span_name: row.purpose,
    $ai_provider: row.servedModelId.startsWith("soniox/")
      ? "soniox"
      : "anthropic",
    $ai_model: row.servedModelId,
    $ai_stream: true,
    $ai_input_tokens: row.inputNoCacheTokens,
    $ai_output_tokens:
      row.status === "interrupted"
        ? (row.estimatedOutputTokens ?? row.outputTokens)
        : row.outputTokens,
    $ai_cache_reporting_exclusive: true,
    $ai_cache_read_input_tokens: row.cacheReadTokens,
    $ai_cache_creation_input_tokens: row.cacheWriteTokens,
    $ai_reasoning_tokens: row.reasoningTokens ?? 0,
    $ai_input_cost_usd: usd(inputNano),
    $ai_output_cost_usd: usd((row.costOutputNanoUsd ?? 0) + estimatedNano),
    $ai_total_cost_usd: usd((row.costNanoUsd ?? 0) + estimatedNano),
    $ai_latency: (row.latencyMs ?? 0) / 1000,
    ...(row.timeToFirstTokenMs === null
      ? {}
      : { $ai_time_to_first_token: row.timeToFirstTokenMs / 1000 }),
    $ai_stop_reason: row.finishReason,
    $ai_is_error: false,
    purpose: row.purpose,
    requested_model: row.requestedModelId,
    interrupted: row.status === "interrupted",
    cost_estimated: estimatedNano > 0,
    credits: row.creditMicros / 1_000_000,
    attempt: row.attempt,
  };
}

export function reportGeneration(callKey: string): void {
  quietly(async () => {
    const [found] = await db
      .select({ call: modelCall, chatId: run.chatId })
      .from(modelCall)
      .leftJoin(run, eq(run.id, modelCall.runId))
      .where(eq(modelCall.callKey, callKey));
    if (!found?.call.userId) {
      return;
    }
    const { call, chatId } = found;
    analyticsClient()?.captureAi({
      distinctId: found.call.userId,
      event: "$ai_generation",
      uuid: eventId(`generation:${callKey}`),
      timestamp: call.finishedAt ?? call.startedAt,
      properties: generationProperties(call, chatId),
    });
  });
}

export function reportToolCall(runId: string, toolCallId: string): void {
  quietly(async () => {
    const [found] = await db
      .select({
        userId: toolCall.userId,
        toolName: toolCall.toolName,
        status: toolCall.status,
        durationMs: toolCall.durationMs,
        finishedAt: toolCall.finishedAt,
        approval: toolCall.approval,
        chatId: run.chatId,
      })
      .from(toolCall)
      .innerJoin(run, eq(run.id, toolCall.runId))
      .where(
        and(eq(toolCall.runId, runId), eq(toolCall.toolCallId, toolCallId)),
      );
    if (!found) {
      return;
    }
    analyticsClient()?.captureAi({
      distinctId: found.userId,
      event: "$ai_span",
      uuid: eventId(`tool:${runId}:${toolCallId}`),
      timestamp: found.finishedAt ?? new Date(),
      properties: {
        $ai_trace_id: runId,
        $ai_session_id: found.chatId,
        $ai_span_id: toolCallId,
        $ai_parent_id: runId,
        $ai_span_name: found.toolName,
        $ai_latency: (found.durationMs ?? 0) / 1000,
        $ai_is_error: found.status === "failed",
        approval: found.approval,
      },
    });
  });
}

/** What a run is there: a trace, named after what it did. */
export function reportTrace(
  name: "answer" | "compaction",
  input: {
    runId: string;
    userId: string;
    chatId: string;
    status: string;
    errorKind: string | null;
    durationMs: number | null;
  },
): void {
  analyticsClient()?.captureAi({
    distinctId: input.userId,
    event: "$ai_trace",
    uuid: eventId(`trace:${input.runId}`),
    timestamp: new Date(),
    properties: {
      $ai_trace_id: input.runId,
      $ai_session_id: input.chatId,
      $ai_span_name: name,
      $ai_latency: (input.durationMs ?? 0) / 1000,
      $ai_is_error: input.status === "failed",
      ...(input.errorKind ? { $ai_error: input.errorKind } : {}),
      status: input.status,
    },
  });
}

/** The answer as a whole: the trace, and the product event about it. */
export function reportAnswer(input: {
  runId: string;
  userId: string;
  chatId: string;
  status: string;
  errorKind: string | null;
  durationMs: number | null;
  timeToFirstTokenMs: number | null;
  toolCalls: number;
  creditMicros: number;
}): void {
  const client = analyticsClient();
  if (!client) {
    return;
  }
  reportTrace("answer", input);
  client.capture({
    distinctId: input.userId,
    event: "answer_finished",
    uuid: eventId(`answer:${input.runId}`),
    timestamp: new Date(),
    properties: {
      $ai_trace_id: input.runId,
      $ai_session_id: input.chatId,
      status: input.status,
      error_kind: input.errorKind,
      duration_ms: input.durationMs,
      time_to_first_token_ms: input.timeToFirstTokenMs,
      tool_calls: input.toolCalls,
      credits: input.creditMicros / 1_000_000,
    },
  });
}

/** A rating, tied to the trace of the answer it is about. */
export function reportRating(
  userId: string,
  messageId: string,
  rating: "up" | "down" | "cleared",
): void {
  quietly(async () => {
    const [row] = await db
      .select({ runId: message.runId })
      .from(message)
      .where(eq(message.id, messageId));
    track(userId, "answer_rated", {
      rating,
      ...(row?.runId ? { $ai_trace_id: row.runId } : {}),
    });
  });
}

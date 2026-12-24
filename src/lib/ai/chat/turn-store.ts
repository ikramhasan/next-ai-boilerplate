import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message, run, toolCall, traceEvent } from "@/db/schema/chat";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { reportAnswer } from "@/lib/analytics/ai";
import { settleRun } from "@/lib/connections/metering";
import { publicError } from "./errors";
import type { RunEnd } from "./metadata";
import type { TurnOutcome } from "./turn-steps";
import type { ChatUIMessage } from "./types";
import {
  interruptLeftoverCalls,
  messageCallFacts,
  refreshRunTotals,
  sumRunCalls,
  waitForRun,
} from "./usage-store";

/*
 * Database side of finishing a turn (`finalizeTurn`). Every write is an
 * upsert or a conditional update, so the step can run again safely.
 */

export async function chatStillExists(chatId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(eq(chat.id, chatId));
  return row !== undefined;
}

/**
 * Reasoning durations of the message an approval run continues, one per
 * reasoning part it already has (null where unknown), so this run's
 * durations line up with the parts it appends.
 */
function earlierReasoningMs(continueFrom?: ChatUIMessage): (number | null)[] {
  if (!continueFrom) {
    return [];
  }
  const known = continueFrom.metadata?.reasoningMs ?? [];
  const count = continueFrom.parts.filter(
    (part) => part.type === "reasoning",
  ).length;
  return Array.from({ length: count }, (_, index) => known[index] ?? null);
}

/** The run's final metadata, from its calls and its row. */
export async function buildRunEnd(
  runId: string,
  outcome: TurnOutcome,
  continueFrom?: ChatUIMessage,
): Promise<RunEnd> {
  await waitForRun(runId);
  await interruptLeftoverCalls(runId);
  await settleRun(runId);
  await refreshRunTotals(runId);
  // The message shows the answer's calls (its summary's included); the
  // title's are billed to the run.
  const totals = await sumRunCalls(runId, "answer");
  const facts = await messageCallFacts(runId, outcome.status === "stopped");
  const [row] = await db
    .select({ startedAt: run.startedAt, finishedAt: run.finishedAt })
    .from(run)
    .where(eq(run.id, runId));
  const [tools] = await db
    .select({ count: sql<string>`count(*)` })
    .from(toolCall)
    .where(and(eq(toolCall.runId, runId), sql`${toolCall.attempts} > 0`));
  const startedAt = row?.startedAt.getTime() ?? Date.now();
  // A re-run keeps the first execution's end time.
  const finishedAt = row?.finishedAt?.getTime() ?? Date.now();
  const end: RunEnd = {
    status: outcome.status,
    finishedAt,
    usage: {
      inputNoCacheTokens: totals.inputNoCacheTokens,
      cacheReadTokens: totals.cacheReadTokens,
      cacheWriteTokens: totals.cacheWriteTokens,
      outputTokens: totals.outputTokens,
      reasoningTokens: totals.reasoningTokens,
      costNanoUsd: totals.unpricedCalls > 0 ? null : totals.costNanoUsd,
      creditMicros: totals.creditMicros,
      modelCalls: totals.modelCalls,
      toolCalls: Number(tools?.count ?? 0),
      durationMs: Math.max(0, finishedAt - startedAt),
    },
  };
  if (totals.interruptedCalls > 0) {
    end.usage.interruptedCalls = totals.interruptedCalls;
  }
  if (totals.firstTokenAt !== null) {
    end.usage.timeToFirstTokenMs = Math.max(0, totals.firstTokenAt - startedAt);
  }
  if (totals.lastServedModelId) {
    end.servedModel = totals.lastServedModelId;
  }
  if (facts.contextTokens !== null) {
    end.contextTokens = facts.contextTokens;
  }
  const reasoningMs = [
    ...earlierReasoningMs(continueFrom),
    ...facts.reasoningMs,
  ];
  if (reasoningMs.length > 0) {
    end.reasoningMs = reasoningMs;
  }
  if (outcome.finishReason) {
    end.finishReason = outcome.finishReason;
  }
  if (outcome.error) {
    end.error = publicError(outcome.error);
  }
  await db
    .update(run)
    .set({ finishedAt: new Date(finishedAt) })
    .where(and(eq(run.id, runId), sql`${run.finishedAt} is null`));
  return end;
}

type LooseToolPart = {
  type: string;
  toolCallId: string;
  toolName?: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { approved?: boolean };
};

function toolPartsOf(saved: ChatUIMessage): LooseToolPart[] {
  return (saved.parts as unknown as LooseToolPart[]).filter(
    (part) =>
      (part.type.startsWith("tool-") || part.type === "dynamic-tool") &&
      typeof part.toolCallId === "string",
  );
}

function toolRowState(part: LooseToolPart, name: string) {
  // Approval is decided per call: a call that went through it keeps its
  // answered approval on the part; one that never asked has none.
  const approved = part.approval?.approved === true;
  if (name === ASK_USER_TOOL && part.state === "input-available") {
    return { status: "awaiting-input", approval: "not-required" } as const;
  }
  switch (part.state) {
    case "approval-requested":
      return { status: "awaiting-approval", approval: "requested" } as const;
    case "approval-responded":
      return {
        status: "input-available",
        approval: part.approval?.approved ? "approved" : "denied",
      } as const;
    case "output-denied":
      return { status: "denied", approval: "denied" } as const;
    case "output-available":
      return {
        status: "succeeded",
        approval: approved ? "approved" : "not-required",
      } as const;
    case "output-error":
      return {
        status: "failed",
        approval: approved ? "approved" : "not-required",
      } as const;
    default:
      return { status: "input-available", approval: "not-required" } as const;
  }
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function upsertToolRow(
  tx: Transaction,
  row: {
    runId: string;
    messageId: string;
    userId: string;
    part: LooseToolPart;
    now: Date;
  },
) {
  const { part } = row;
  const name = part.toolName ?? part.type.replace(/^tool-/, "");
  const state = toolRowState(part, name);
  // Questions and answers are conversation content: never kept here.
  const content = name !== ASK_USER_TOOL;
  await tx
    .insert(toolCall)
    .values({
      runId: row.runId,
      messageId: row.messageId,
      userId: row.userId,
      toolCallId: part.toolCallId,
      toolName: name,
      input: content ? (part.input ?? null) : null,
      output: content ? (part.output ?? null) : null,
      // An invalid call's error can quote its input.
      error: content ? (part.errorText ?? null) : null,
      status: state.status,
      approval: state.approval,
    })
    .onConflictDoUpdate({
      target: [toolCall.runId, toolCall.toolCallId],
      // An executed call keeps what the tool step recorded.
      set: {
        approval: sql`case when ${toolCall.attempts} > 0 then ${toolCall.approval} else excluded.approval end`,
        status: sql`case when ${toolCall.attempts} > 0 then ${toolCall.status} else excluded.status end`,
        output: sql`coalesce(${toolCall.output}, excluded.output)`,
        error: sql`coalesce(${toolCall.error}, excluded.error)`,
        updatedAt: row.now,
      },
    });
}

/**
 * The run's own trace entry. The SDK reports a run's telemetry when the run
 * ends and loses it when that report fails (it does for runs that end in a
 * provider error), so the outcome is always recorded here too.
 */
function runEndTrace(
  runId: string,
  runEnd: RunEnd,
  error: TurnOutcome["error"],
  now: Date,
): typeof traceEvent.$inferInsert {
  return {
    runId,
    type: "runEnd",
    occurredAt: now,
    dedupeKey: `${runId}:runEnd`,
    data: {
      status: runEnd.status,
      finishReason: runEnd.finishReason ?? null,
      error: error
        ? { kind: error.kind, detail: error.detail.slice(0, 500) }
        : null,
      usage: { ...runEnd.usage },
      servedModel: runEnd.servedModel ?? null,
    },
    bytes: 0,
  };
}

export async function saveTurn(input: {
  runId: string;
  chatId: string;
  message: ChatUIMessage;
  runEnd: RunEnd;
  error: TurnOutcome["error"];
  toolCallIds: ReadonlySet<string>;
}): Promise<void> {
  const { runId, chatId, message: saved, runEnd } = input;
  // Writes only into the chat and message its run row names.
  const owner = await waitForRun(runId, {
    chatId,
    assistantMessageId: saved.id,
  });
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(message)
      .values({
        id: saved.id,
        chatId,
        role: "assistant",
        parts: saved.parts as unknown[],
        metadata: (saved.metadata ?? null) as Record<string, unknown> | null,
        status: runEnd.status,
        runId,
      })
      .onConflictDoUpdate({
        target: message.id,
        set: {
          parts: saved.parts as unknown[],
          metadata: (saved.metadata ?? null) as Record<string, unknown> | null,
          status: runEnd.status,
          runId,
          updatedAt: now,
        },
      });

    for (const part of toolPartsOf(saved)) {
      // Calls from an earlier run of the message were recorded by that run.
      if (input.toolCallIds.has(part.toolCallId)) {
        await upsertToolRow(tx, {
          runId,
          messageId: saved.id,
          userId: owner.userId,
          part,
          now,
        });
      }
    }

    const error = input.error
      ? { ...publicError(input.error), detail: input.error.detail }
      : null;
    await tx
      .update(run)
      .set({
        status: runEnd.status,
        finishReason: runEnd.finishReason ?? null,
        error,
        durationMs: runEnd.usage.durationMs ?? null,
        timeToFirstTokenMs: runEnd.usage.timeToFirstTokenMs ?? null,
        toolCalls: runEnd.usage.toolCalls,
        updatedAt: now,
      })
      .where(eq(run.id, runId));

    await tx
      .insert(traceEvent)
      .values(runEndTrace(runId, runEnd, input.error, now))
      .onConflictDoNothing({ target: traceEvent.dedupeKey });

    await tx
      .update(chat)
      .set({
        activeRunId: null,
        activeMessageId: null,
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(and(eq(chat.id, chatId), eq(chat.activeRunId, runId)));
  });
  reportAnswer({
    runId,
    chatId,
    userId: owner.userId,
    status: runEnd.status,
    errorKind: input.error?.kind ?? null,
    durationMs: runEnd.usage.durationMs ?? null,
    timeToFirstTokenMs: runEnd.usage.timeToFirstTokenMs ?? null,
    toolCalls: runEnd.usage.toolCalls,
    creditMicros: runEnd.usage.creditMicros ?? 0,
  });
}

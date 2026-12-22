import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { run, toolCall } from "@/db/schema/chat";
import { waitForActiveRun } from "@/lib/ai/chat/usage-store";
import { reportToolCall } from "@/lib/analytics/ai";
import type { ToolContext } from "./run-tool";
import type { ChatToolName } from "./schemas";

/*
 * `tool_call` rows for tool executions. One row per (run, tool call id);
 * repeated executions (crash, retry) update it and count `attempts`.
 */

export async function startToolCall(input: {
  runId: string;
  toolCallId: string;
  toolName: ChatToolName;
  input: unknown;
  attempt: number;
}): Promise<ToolContext> {
  await waitForActiveRun(input.runId);
  const [owner] = await db
    .select({
      userId: run.userId,
      chatId: run.chatId,
      messageId: run.assistantMessageId,
      timeZone: run.timeZone,
    })
    .from(run)
    .where(eq(run.id, input.runId));
  if (!owner) {
    throw new Error(`Run ${input.runId} has no row.`);
  }
  const approval = (await wasAskedBefore({
    messageId: owner.messageId,
    runId: input.runId,
    toolCallId: input.toolCallId,
  }))
    ? "approved"
    : "not-required";
  const now = new Date();
  await db
    .insert(toolCall)
    .values({
      runId: input.runId,
      messageId: owner.messageId,
      userId: owner.userId,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      input: input.input ?? null,
      status: "running",
      approval,
      attempts: input.attempt,
      startedAt: now,
    })
    .onConflictDoUpdate({
      target: [toolCall.runId, toolCall.toolCallId],
      set: {
        status: "running",
        attempts: sql`greatest(${toolCall.attempts}, ${input.attempt})`,
        startedAt: sql`coalesce(${toolCall.startedAt}, ${now})`,
        updatedAt: now,
      },
    });
  return {
    userId: owner.userId,
    chatId: owner.chatId,
    messageId: owner.messageId,
    runId: input.runId,
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    attempt: input.attempt,
    timeZone: owner.timeZone,
  };
}

/**
 * Whether an earlier run of the message asked the user to approve this
 * call. Whether a call needs approval is decided per call (`approval.ts`);
 * the agent runs a call that was asked about only after the user approved
 * the signed request, in the continuation run, so a tool step that finds
 * the request ran approved. Anything else ran without asking.
 */
async function wasAskedBefore(input: {
  messageId: string;
  runId: string;
  toolCallId: string;
}): Promise<boolean> {
  const [row] = await db
    .select({ id: toolCall.id })
    .from(toolCall)
    .where(
      and(
        eq(toolCall.messageId, input.messageId),
        eq(toolCall.toolCallId, input.toolCallId),
        ne(toolCall.runId, input.runId),
        inArray(toolCall.approval, ["requested", "approved"]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

function where(runId: string, toolCallId: string) {
  return and(eq(toolCall.runId, runId), eq(toolCall.toolCallId, toolCallId));
}

export async function finishToolCall(input: {
  runId: string;
  toolCallId: string;
  output: unknown;
  durationMs: number;
}) {
  await db
    .update(toolCall)
    .set({
      status: "succeeded",
      output: input.output ?? null,
      error: null,
      durationMs: input.durationMs,
      finishedAt: new Date(),
    })
    .where(where(input.runId, input.toolCallId));
  reportToolCall(input.runId, input.toolCallId);
}

export async function failToolCall(input: {
  runId: string;
  toolCallId: string;
  error: string;
  durationMs: number;
}) {
  await db
    .update(toolCall)
    .set({
      status: "failed",
      error: input.error.slice(0, 2000),
      durationMs: input.durationMs,
      finishedAt: new Date(),
    })
    .where(where(input.runId, input.toolCallId));
  reportToolCall(input.runId, input.toolCallId);
}

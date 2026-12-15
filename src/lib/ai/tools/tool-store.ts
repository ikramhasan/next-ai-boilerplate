import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { run, toolCall } from "@/db/schema/chat";
import { waitForActiveRun } from "@/lib/ai/chat/usage-store";
import type { ToolContext } from "./run-tool";
import { APPROVAL_TOOLS, type ChatToolName } from "./schemas";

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
      approval: APPROVAL_TOOLS.has(input.toolName)
        ? "approved"
        : "not-required",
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
}

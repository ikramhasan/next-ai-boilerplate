import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message, run } from "@/db/schema/chat";
import type { ChatToolFeatures } from "@/lib/ai/tools/schemas";
import { reportTrace } from "@/lib/analytics/ai";
import { estimateCompactedContext } from "./compaction-run";
import { compactionFor } from "./compaction-store";
import { mapChatError, publicError } from "./errors";
import {
  addUsage,
  emptyUsage,
  toMessageUsage,
  type UsageSums,
} from "./metadata";
import { buildRunEnd } from "./turn-store";
import { type ChatMessageMetadata, isFullUsage } from "./types";

/*
 * The end of a "Compact now" run (`compact-now.ts`). Safe to run again:
 * every figure is recomputed from the run's calls and its frozen base.
 */

const ROW_WAIT_MS = 15_000;
const ROW_POLL_MS = 200;

/**
 * Whether the run has its row, written just after it starts. One the server
 * refused at the last moment never gets it and is stopped: it must end at
 * once (no retries), since it holds the chat until then.
 */
export async function compactionRecorded(
  runId: string,
  abortSignal?: AbortSignal,
): Promise<boolean> {
  const deadline = Date.now() + (abortSignal ? ROW_WAIT_MS : 0);
  for (;;) {
    const [row] = await db
      .select({ id: run.id })
      .from(run)
      .where(eq(run.id, runId));
    if (row) {
      return true;
    }
    if (abortSignal?.aborted || Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, ROW_POLL_MS));
  }
}

function statusOf(summarized: boolean, stopped: boolean) {
  if (summarized) {
    return "completed";
  }
  return stopped ? "stopped" : "failed";
}

/**
 * End the run and free the chat. What the call cost is added to the answer
 * the summary goes through, whatever came of it (an answer that follows a
 * summary shows its cost the same way), and with a summary the context
 * shrinks to it. Returns the metadata the run's row on screen ends with, or
 * null when the chat is gone or the run never got its row.
 */
export async function endCompaction(input: {
  runId: string;
  chatId: string;
  messageId: string;
  features: ChatToolFeatures;
  stopped: boolean;
}): Promise<ChatMessageMetadata | null> {
  if (!(await compactionRecorded(input.runId))) {
    return null;
  }
  const block = await compactionFor(input.chatId, input.messageId);
  const status = statusOf(block !== null, input.stopped);
  const end = await buildRunEnd(input.runId, { status });
  // The answer's own times stay: these are not part of writing it.
  const { durationMs, timeToFirstTokenMs: _none, ...spent } = end.usage;
  const contextTokens = block
    ? await estimateCompactedContext(block.summary, input.features)
    : null;
  const error =
    status === "failed"
      ? mapChatError(new Error("No summary came back."))
      : null;
  const now = new Date();
  const ended = await db.transaction(async (tx) => {
    const [stored] = await tx
      .select({
        metadata: message.metadata,
        base: run.messageUsageBase,
        userId: run.userId,
      })
      .from(message)
      .innerJoin(run, eq(run.assistantMessageId, message.id))
      .where(and(eq(message.id, input.messageId), eq(run.id, input.runId)))
      .for("update", { of: message });
    if (!stored) {
      return null;
    }
    const metadata = (stored.metadata ?? {}) as ChatMessageMetadata;
    const before = isFullUsage(metadata.usage) ? metadata.usage : undefined;
    const usage = toMessageUsage(
      addUsage((stored.base as UsageSums | null) ?? emptyUsage(), spent),
      { servedModel: before?.model, requestedModel: before?.requestedModel },
      contextTokens ?? before?.contextTokens,
    );
    await tx
      .update(message)
      .set({
        metadata: { ...metadata, usage } as Record<string, unknown>,
        updatedAt: now,
      })
      .where(eq(message.id, input.messageId));
    await tx
      .update(run)
      .set({
        status,
        durationMs: durationMs ?? null,
        error: error ? { ...publicError(error), detail: error.detail } : null,
        updatedAt: now,
      })
      .where(eq(run.id, input.runId));
    await tx
      .update(chat)
      .set({ activeRunId: null, updatedAt: now })
      .where(and(eq(chat.id, input.chatId), eq(chat.activeRunId, input.runId)));
    return {
      userId: stored.userId,
      metadata: {
        status,
        compaction: block ? "done" : "skipped",
        usage,
      } satisfies ChatMessageMetadata,
    };
  });
  if (!ended) {
    return null;
  }
  reportTrace("compaction", {
    runId: input.runId,
    chatId: input.chatId,
    userId: ended.userId,
    status,
    errorKind: error?.kind ?? null,
    durationMs: durationMs ?? null,
  });
  return ended.metadata;
}

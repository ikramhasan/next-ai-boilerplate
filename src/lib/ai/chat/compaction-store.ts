import "server-only";
import { and, eq, inArray, max } from "drizzle-orm";
import { db } from "@/db/client";
import { chatCompaction, modelCall, run } from "@/db/schema/chat";
import type { CompactionBlock } from "./compaction";

/*
 * `chat_compaction` (`compaction.ts`). A summary belongs to one user
 * message of one chat; callers pass the chat they already checked the
 * owner of.
 */

/**
 * The latest summary on a branch: of the messages in `path` (root first),
 * the last one a summary was made for. Null when none was.
 */
export async function latestCompaction(
  chatId: string,
  path: readonly { id: string }[],
): Promise<CompactionBlock | null> {
  if (path.length === 0) {
    return null;
  }
  const rows = await db
    .select({
      messageId: chatCompaction.messageId,
      summary: chatCompaction.summary,
      signature: chatCompaction.signature,
    })
    .from(chatCompaction)
    .where(
      and(
        eq(chatCompaction.chatId, chatId),
        inArray(
          chatCompaction.messageId,
          path.map((message) => message.id),
        ),
      ),
    );
  if (rows.length === 0) {
    return null;
  }
  const byMessage = new Map(rows.map((row) => [row.messageId, row]));
  for (let index = path.length - 1; index >= 0; index--) {
    const row = byMessage.get(path[index]?.id ?? "");
    if (row) {
      return row;
    }
  }
  return null;
}

/** The summary made for `messageId`, if any (a re-run step finds its own). */
export async function compactionFor(
  chatId: string,
  messageId: string,
): Promise<CompactionBlock | null> {
  const [row] = await db
    .select({
      messageId: chatCompaction.messageId,
      summary: chatCompaction.summary,
      signature: chatCompaction.signature,
    })
    .from(chatCompaction)
    .where(
      and(
        eq(chatCompaction.chatId, chatId),
        eq(chatCompaction.messageId, messageId),
      ),
    );
  return row ?? null;
}

/**
 * Store a summary. The first one for a message wins: a step that ran twice
 * returns the summary already stored.
 */
export async function saveCompaction(input: {
  chatId: string;
  runId: string;
  modelId: string;
  block: CompactionBlock;
}): Promise<CompactionBlock> {
  await db
    .insert(chatCompaction)
    .values({
      chatId: input.chatId,
      messageId: input.block.messageId,
      runId: input.runId,
      modelId: input.modelId,
      summary: input.block.summary,
      signature: input.block.signature,
    })
    .onConflictDoNothing({ target: chatCompaction.messageId });
  return (
    (await compactionFor(input.chatId, input.block.messageId)) ?? input.block
  );
}

/**
 * When the latest model call of an answer started: its prompt cache entry
 * lives from then. Null when it made none.
 */
export async function lastAnswerCallAt(
  assistantMessageId: string,
): Promise<Date | null> {
  const [row] = await db
    .select({ startedAt: max(modelCall.startedAt) })
    .from(modelCall)
    .innerJoin(run, eq(run.id, modelCall.runId))
    .where(
      and(
        eq(run.assistantMessageId, assistantMessageId),
        eq(modelCall.purpose, "chat"),
      ),
    );
  return row?.startedAt ?? null;
}

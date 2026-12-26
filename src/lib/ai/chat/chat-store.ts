import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message, modelCall, run, turnStart } from "@/db/schema/chat";
import {
  COMPACTION_TIMEOUT_MS,
  isOverConcurrencyCap,
  STALE_RUN_MS,
  TURN_START_TTL_MS,
} from "@/lib/ai/limits";
import type { ChatMessageMetadata, ChatUIMessage } from "./types";

/*
 * Queries shared by the routes and the data-access module. Every function
 * that takes a user id only ever returns that user's rows.
 */

export type MessageRow = typeof message.$inferSelect;

export function toUIMessage(row: MessageRow): ChatUIMessage {
  return {
    id: row.id,
    role: row.role,
    parts: row.parts as ChatUIMessage["parts"],
    ...(row.metadata ? { metadata: row.metadata as ChatMessageMetadata } : {}),
  };
}

/** The chat if `userId` owns it; null when missing or someone else's. */
export async function findOwnedChat(userId: string, chatId: string) {
  const [row] = await db
    .select()
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
  return row ?? null;
}

/** Whether a chat with this id exists at all (any owner). */
export async function chatExists(chatId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(eq(chat.id, chatId));
  return row !== undefined;
}

/**
 * How many turns the chat has started. Read before a turn is planned and
 * again before it is recorded: a different number means another turn began in
 * between, and the plan was made from a conversation that has moved on.
 */
export async function countRuns(
  chatId: string,
  executor: Pick<typeof db, "$count"> = db,
): Promise<number> {
  return executor.$count(run, eq(run.chatId, chatId));
}

export async function findMessage(chatId: string, messageId: string) {
  const [row] = await db
    .select()
    .from(message)
    .where(and(eq(message.id, messageId), eq(message.chatId, chatId)));
  return row ?? null;
}

/** The ids of `leafId` and its ancestors, root first. */
export async function messagePathIds(
  chatId: string,
  leafId: string,
  executor: Pick<typeof db, "execute"> = db,
): Promise<string[]> {
  const result = await executor.execute<{ id: string; depth: number }>(sql`
    with recursive path as (
      select id, parent_id, 0 as depth
      from ${message}
      where id = ${leafId} and chat_id = ${chatId}
      union all
      select m.id, m.parent_id, path.depth + 1
      from ${message} m
      join path on m.id = path.parent_id
      where m.chat_id = ${chatId} and path.depth < 10000
    )
    select id, depth from path
  `);
  return result.rows
    .sort((a, b) => Number(b.depth) - Number(a.depth))
    .map((row) => row.id);
}

/** `leafId` and its ancestors, root first. Empty when `leafId` is null. */
export async function messagePath(
  chatId: string,
  leafId: string | null,
): Promise<MessageRow[]> {
  if (!leafId) {
    return [];
  }
  const ids = await messagePathIds(chatId, leafId);
  if (ids.length === 0) {
    return [];
  }
  const rows = await db
    .select()
    .from(message)
    .where(and(eq(message.chatId, chatId), inArray(message.id, ids)));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is MessageRow => row !== undefined);
}

/**
 * Claim one of the user's concurrent-turn slots, or null when they are all
 * taken: by runs still streaming (ignoring long-dead ones), by summaries
 * still being written for a turn that was stopped, its chat deleted too
 * (the turn is over, the paid call is not) or by other turns being started right now
 * (`turn_start`). Check and claim are one
 * transaction under a per-user advisory lock, so parallel requests are
 * counted one after another: the lock is held for a few milliseconds, never
 * while a run starts. The claim is released by `recordTurn` (in the
 * transaction that writes the run row) or `releaseTurnStart`.
 */
export async function claimTurnStart(
  userId: string,
  now = new Date(),
): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`turn-start:${userId}`}, 0))`,
    );
    await tx
      .delete(turnStart)
      .where(
        and(
          eq(turnStart.userId, userId),
          lt(turnStart.createdAt, new Date(now.getTime() - TURN_START_TTL_MS)),
        ),
      );
    const [row] = await tx
      .execute<{ busy: string }>(sql`
      select
        (select count(*) from ${run}
          where ${run.userId} = ${userId}
            and ${run.status} = 'running'
            and ${run.startedAt} > ${new Date(now.getTime() - STALE_RUN_MS)})
        + (select count(*) from ${modelCall}
          left join ${run} on ${run.id} = ${modelCall.runId}
          where ${modelCall.userId} = ${userId}
            and ${modelCall.purpose} = 'compaction'
            and ${modelCall.status} = 'started'
            and ${modelCall.startedAt} > ${new Date(now.getTime() - COMPACTION_TIMEOUT_MS)}
            and (${run.id} is null or ${run.status} <> 'running'))
        + (select count(*) from ${turnStart}
          where ${turnStart.userId} = ${userId}) as busy
    `)
      .then((result) => result.rows);
    if (isOverConcurrencyCap(Number(row?.busy ?? 0))) {
      return null;
    }
    const [claimed] = await tx
      .insert(turnStart)
      .values({ userId, createdAt: now })
      .returning({ id: turnStart.id });
    return claimed?.id ?? null;
  });
}

/** Give a claimed slot back (the turn did not start). */
export async function releaseTurnStart(claimId: string): Promise<void> {
  await db.delete(turnStart).where(eq(turnStart.id, claimId));
}

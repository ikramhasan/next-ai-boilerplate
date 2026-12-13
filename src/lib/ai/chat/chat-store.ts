import "server-only";
import { and, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { STALE_RUN_MS, utcDayStart } from "@/lib/ai/limits";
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

export async function findMessage(chatId: string, messageId: string) {
  const [row] = await db
    .select()
    .from(message)
    .where(and(eq(message.id, messageId), eq(message.chatId, chatId)));
  return row ?? null;
}

/** `leafId` and its ancestors, root first. Empty when `leafId` is null. */
export async function messagePath(
  chatId: string,
  leafId: string | null,
): Promise<MessageRow[]> {
  if (!leafId) {
    return [];
  }
  const result = await db.execute<{ id: string; depth: number }>(sql`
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
  const ids = result.rows
    .sort((a, b) => Number(b.depth) - Number(a.depth))
    .map((row) => row.id);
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

/** Recorded model spend of the user since the start of the UTC day. */
export async function spentToday(userId: string, now = new Date()) {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${modelCall.costNanoUsd}), 0)` })
    .from(modelCall)
    .where(
      and(
        eq(modelCall.userId, userId),
        gte(modelCall.createdAt, utcDayStart(now)),
      ),
    );
  return Number(row?.total ?? 0);
}

/** The user's runs still streaming (ignoring long-dead ones). */
export async function runningRuns(userId: string, now = new Date()) {
  const [row] = await db
    .select({ count: sql<string>`count(*)` })
    .from(run)
    .where(
      and(
        eq(run.userId, userId),
        eq(run.status, "running"),
        gt(run.startedAt, new Date(now.getTime() - STALE_RUN_MS)),
      ),
    );
  return Number(row?.count ?? 0);
}

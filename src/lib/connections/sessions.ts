import { log } from "@/lib/log";
import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { chat } from "@/db/schema/chat";
import { connectionSession } from "@/db/schema/connection";
import { env } from "@/env";
import { getBackend } from "./backend";
import { connectionsSource } from "./config";
import { ConnectionNotFoundError } from "./errors";

/*
 * Composio tool-router sessions, created on first use and kept (they do
 * not expire): one per chat for its tool calls, one per user for the
 * catalogue page, per backend (`source`: a mock session id is never sent
 * to Composio, nor the reverse). Creating one costs a Composio call, and two requests can
 * race to create the same one: both create at Composio, one insert wins
 * on the unique index, the loser deletes its own session and uses the
 * winner's.
 */

/** Where Composio sends the browser after a connect flow. */
export function connectionsCallbackUrl(): string {
  return new URL("/connections/callback", env.BETTER_AUTH_URL).href;
}

/** The user's session for the catalogue page (connect links). */
export async function getAccountSessionId(userId: string): Promise<string> {
  return getOrCreate(userId, null);
}

/**
 * The session of one of the user's chats. Someone else's chat, or a chat
 * that does not exist, is `ConnectionNotFoundError` either way.
 */
export async function getChatSessionId(
  userId: string,
  chatId: string,
): Promise<string> {
  if (!z.uuid().safeParse(chatId).success) {
    throw new ConnectionNotFoundError();
  }
  const [owned] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
  if (!owned) {
    throw new ConnectionNotFoundError();
  }
  return getOrCreate(userId, chatId);
}

async function stored(userId: string, chatId: string | null) {
  const [row] = await db
    .select({ composioSessionId: connectionSession.composioSessionId })
    .from(connectionSession)
    .where(
      and(
        eq(connectionSession.source, connectionsSource()),
        eq(connectionSession.userId, userId),
        chatId === null
          ? isNull(connectionSession.chatId)
          : eq(connectionSession.chatId, chatId),
      ),
    );
  return row?.composioSessionId ?? null;
}

async function getOrCreate(
  userId: string,
  chatId: string | null,
): Promise<string> {
  const existing = await stored(userId, chatId);
  if (existing) {
    return existing;
  }
  const backend = getBackend();
  const { sessionId } = await backend.createSession(userId, {
    callbackUrl: connectionsCallbackUrl(),
  });
  const [inserted] = await db
    .insert(connectionSession)
    .values({
      userId,
      chatId,
      source: connectionsSource(),
      composioSessionId: sessionId,
    })
    .onConflictDoNothing()
    .returning({ id: connectionSession.id });
  if (inserted) {
    return sessionId;
  }
  // Lost the race: keep the winner's session, drop ours.
  await backend.deleteSession(sessionId).catch((error: unknown) => {
    log.error("[connections] failed to delete a duplicate session", error);
  });
  const winner = await stored(userId, chatId);
  if (!winner) {
    // The winner's chat was deleted in between.
    throw new ConnectionNotFoundError();
  }
  return winner;
}

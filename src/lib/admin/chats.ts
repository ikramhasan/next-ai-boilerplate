import "server-only";
import { and, count, desc, eq, gt, sql } from "drizzle-orm";
import type {
  ChatRunDetails,
  RunToolPayload,
} from "@/components/ui/run-inspector";
import { db } from "@/db/client";
import { adminEvent } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import type { Locale } from "@/i18n/config";
import { findOwnedChat } from "@/lib/ai/chat/chat-store";
import { readChatBranch } from "@/lib/ai/chat/data";
import {
  getChatRunDetails,
  getChatToolPayload,
} from "@/lib/ai/chat/run-details";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import {
  findServableAttachment,
  type ServableAttachment,
} from "@/lib/attachments/store";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { type BranchInfo, branchesOf } from "@/lib/chat-ui/chat-snapshot";
import { getChatFeedback } from "@/lib/feedback/store";
import type { ChatFeedback } from "@/lib/feedback/types";
import { insertAdminEvent, requestOrigin } from "./audit";
import type { AdminChatListOptions, AdminChatViewOptions } from "./filters";

/*
 * Admins reading users' conversations: the one way conversation content
 * (chat titles, message text, reasoning, tool inputs and outputs, `askUser`
 * questions and answers, attachments) reaches an admin. Nothing else in
 * `src/lib/admin/` returns content (`admin-content.test.ts` checks).
 *
 * 1. Every function takes the `AdminContext` and calls `assertAdmin`. A
 *    chat that is not the URL's user's, a malformed id or a missing row is
 *    null (the ordinary not-found), exactly like a missing one.
 * 2. Every read is recorded in `admin_event` before any content is
 *    returned: `chat.list` (the admin opened a user's list, which shows
 *    titles) and `chat.view` (a chat, its attachments or its run details),
 *    with the target user and, for a view, `details.chatId`. If the insert
 *    fails, it throws and nothing is returned. The same admin reading the
 *    same list or chat again within `ADMIN_CHAT_AUDIT_WINDOW_MS` adds no
 *    new row; rows are never updated.
 * 3. Read-only: nothing here writes `chat`, `message`, `run`, `attachment`
 *    or anything else the owner would notice. The branch shown follows
 *    `?message=` without touching `selected_leaf_id`, and `last_read_at`
 *    is never set.
 */

/** Repeat reads by the same admin of the same list or chat inside this window add no audit row. */
export const ADMIN_CHAT_AUDIT_WINDOW_MS = 30 * 60 * 1000;

/** @public Chats per page of a user's list. */
export const ADMIN_CHATS_PAGE_SIZE = 25;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID from a URL, lowercased; null for anything else. */
function idOf(value: string): string | null {
  return UUID.test(value) ? value.toLowerCase() : null;
}

/** Whose chats these are. */
export interface AdminChatOwner {
  id: string;
  name: string;
  email: string;
}

export interface AdminChatRow {
  id: string;
  /** Null until the title step names it ("Untitled"). */
  title: string | null;
  /** The model of the latest turn. */
  modelId: string;
  createdAt: Date;
  lastMessageAt: Date;
  /** Every message in the chat, all branches. */
  messageCount: number;
  archived: boolean;
  /** An answer is being written right now. */
  running: boolean;
}

export interface AdminChatList {
  owner: AdminChatOwner;
  rows: AdminChatRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface AdminChatView {
  owner: AdminChatOwner;
  chat: Omit<AdminChatRow, "messageCount">;
  /** The branch shown, root first, with full usage (the viewer is an admin). */
  messages: ChatUIMessage[];
  /** Sibling versions, by message id (only messages that have some). */
  branches: Record<string, BranchInfo>;
  /** The `?message=` this branch goes through, when it is in this chat. */
  focusMessageId: string | null;
  /** The answer being written when this was read (shown as stored). */
  writingMessageId: string | null;
  /** The owner's ratings (and notes) of this chat's answers, all branches. */
  feedback: ChatFeedback;
}

async function findOwner(userId: string): Promise<AdminChatOwner | null> {
  const [row] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  return row ?? null;
}

/**
 * Write the audit row for this read, unless the same admin made the same
 * read inside the window. Throws when the insert fails, so the caller
 * returns nothing. Serialised per (admin, action, target, chat) so parallel
 * requests (a chat's thumbnails) add one row, not several.
 */
async function recordChatAccess(
  admin: AdminContext,
  action: "chat.list" | "chat.view",
  owner: AdminChatOwner,
  chatId: string | null,
): Promise<void> {
  const origin = await requestOrigin();
  const key = `admin-chat-audit:${admin.user.id}:${action}:${owner.id}:${chatId ?? ""}`;
  const windowSeconds = ADMIN_CHAT_AUDIT_WINDOW_MS / 1000;
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
    );
    const [recent] = await tx
      .select({ id: adminEvent.id })
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.actorUserId, admin.user.id),
          eq(adminEvent.action, action),
          eq(adminEvent.targetUserId, owner.id),
          chatId === null
            ? undefined
            : sql`${adminEvent.details} ->> 'chatId' = ${chatId}`,
          gt(
            adminEvent.createdAt,
            sql`now() - make_interval(secs => ${windowSeconds})`,
          ),
        ),
      )
      .limit(1);
    if (recent) {
      return;
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action,
      target: { id: owner.id, email: owner.email },
      details: chatId === null ? undefined : { chatId },
    });
  });
}

/** The owner and their chat, or null (malformed, missing, not theirs). */
async function ownedChat(userId: string, chatId: string) {
  const ownerId = idOf(userId);
  const id = idOf(chatId);
  if (!(ownerId && id)) {
    return null;
  }
  const owner = await findOwner(ownerId);
  if (!owner) {
    return null;
  }
  const row = await findOwnedChat(owner.id, id);
  return row ? { owner, row } : null;
}

/**
 * A user's chats, newest activity first, one page. Records `chat.list`
 * (titles are content). Null when there is no such user.
 */
export async function listAdminUserChats(
  admin: AdminContext,
  userId: string,
  options: AdminChatListOptions,
): Promise<AdminChatList | null> {
  assertAdmin(admin);
  const ownerId = idOf(userId);
  const owner = ownerId ? await findOwner(ownerId) : null;
  if (!owner) {
    return null;
  }
  await recordChatAccess(admin, "chat.list", owner, null);
  const pageSize = ADMIN_CHATS_PAGE_SIZE;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: chat.id,
        title: chat.title,
        modelId: chat.modelId,
        createdAt: chat.createdAt,
        lastMessageAt: chat.lastMessageAt,
        archivedAt: chat.archivedAt,
        activeRunId: chat.activeRunId,
        messageCount: sql<number>`(
          select count(*)::int from message m where m.chat_id = "chat"."id")`,
      })
      .from(chat)
      .where(eq(chat.userId, owner.id))
      .orderBy(desc(chat.lastMessageAt), desc(chat.id))
      .limit(pageSize)
      .offset((options.page - 1) * pageSize),
    db.select({ total: count() }).from(chat).where(eq(chat.userId, owner.id)),
  ]);
  const totalCount = total?.total ?? 0;
  return {
    owner,
    rows: rows.map((row) => ({
      id: row.id,
      title: row.title,
      modelId: row.modelId,
      createdAt: row.createdAt,
      lastMessageAt: row.lastMessageAt,
      messageCount: Number(row.messageCount),
      archived: row.archivedAt !== null,
      running: row.activeRunId !== null,
    })),
    total: totalCount,
    page: options.page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(totalCount / pageSize)),
  };
}

/**
 * One chat of `userId`, as its owner would see it (with usage), on the
 * owner's selected branch or the one through `options.message`. Records
 * `chat.view`. Null when the chat is not that user's (or does not exist).
 */
export async function getAdminChat(
  admin: AdminContext,
  userId: string,
  chatId: string,
  options: AdminChatViewOptions,
): Promise<AdminChatView | null> {
  assertAdmin(admin);
  const found = await ownedChat(userId, chatId);
  if (!found) {
    return null;
  }
  const { owner, row } = found;
  await recordChatAccess(admin, "chat.view", owner, row.id);
  const [loaded, feedback] = await Promise.all([
    readChatBranch(row, options.message ?? null, { showUsage: true }),
    getChatFeedback(owner.id, row.id),
  ]);
  return {
    owner,
    chat: {
      id: row.id,
      title: row.title,
      modelId: row.modelId,
      createdAt: row.createdAt,
      lastMessageAt: row.lastMessageAt,
      archived: row.archivedAt !== null,
      running: row.activeRunId !== null,
    },
    messages: loaded.uiMessages,
    branches: branchesOf(loaded.messages),
    focusMessageId: loaded.throughMessageId,
    writingMessageId: loaded.activeRunId ? loaded.activeMessageId : null,
    feedback,
  };
}

/**
 * An attachment of one chat of `userId`, ready, for serving. Records
 * `chat.view` for that chat first, so no file is served without an audit
 * row for its chat. Null for anything else.
 */
export async function getAdminChatAttachment(
  admin: AdminContext,
  target: { userId: string; chatId: string; attachmentId: string },
): Promise<ServableAttachment | null> {
  assertAdmin(admin);
  const attachmentId = idOf(target.attachmentId);
  const found = await ownedChat(target.userId, target.chatId);
  if (!(found && attachmentId)) {
    return null;
  }
  const { owner, row } = found;
  const file = await findServableAttachment({
    id: attachmentId,
    userId: owner.id,
    chatId: row.id,
  });
  if (!file) {
    return null;
  }
  await recordChatAccess(admin, "chat.view", owner, row.id);
  return file;
}

/**
 * The run inspector's view of one chat of `userId`: every turn, model call
 * and tool call. It quotes the user's messages and what tools were asked,
 * so it is a `chat.view` like the chat, whether the chat was opened or not.
 */
export async function getAdminChatRuns(
  admin: AdminContext,
  target: { userId: string; chatId: string },
  /** The language of the statuses in it (`getRequestLocale()`). */
  locale: Locale,
): Promise<ChatRunDetails | null> {
  assertAdmin(admin);
  const found = await ownedChat(target.userId, target.chatId);
  if (!found) {
    return null;
  }
  const { owner, row } = found;
  await recordChatAccess(admin, "chat.view", owner, row.id);
  return getChatRunDetails(owner.id, row.id, locale);
}

/** One tool call's input and output in one chat of `userId`. */
export async function getAdminToolPayload(
  admin: AdminContext,
  target: { userId: string; chatId: string; callId: string },
): Promise<RunToolPayload | null> {
  assertAdmin(admin);
  const callId = idOf(target.callId);
  const found = await ownedChat(target.userId, target.chatId);
  if (!(found && callId)) {
    return null;
  }
  const { owner, row } = found;
  const payload = await getChatToolPayload(owner.id, row.id, callId);
  if (!payload) {
    return null;
  }
  await recordChatAccess(admin, "chat.view", owner, row.id);
  return payload;
}

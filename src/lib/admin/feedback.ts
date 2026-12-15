import "server-only";
import {
  and,
  desc,
  eq,
  ilike,
  isNotNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { messageFeedback } from "@/db/schema/feedback";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import type { MessageFeedbackRating } from "@/lib/feedback/types";
import { type AdminFeedbackFilters, escapeLike } from "./filters";

/*
 * Users' ratings of answers, for admins (`/admin/feedback`).
 *
 * A rating and its note are feedback the user addressed to the people
 * running the app, so they are shown without an audit row. Nothing else of
 * the conversation is read here: no chat title, no message text, no excerpt
 * of the answer (`admin-content.test.ts` allows this module the
 * `message_feedback` table and nothing more). The conversation itself is
 * one click away, through `chats.ts`, which records the read.
 *
 * The model is metadata: the latest run of the rated message, and the
 * model its answering call was served by (after a fallback, not the one
 * requested).
 */

export interface AdminFeedbackUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export interface AdminFeedbackRow {
  id: string;
  rating: MessageFeedbackRating;
  /** The user's note (null: none). */
  comment: string | null;
  createdAt: Date;
  updatedAt: Date;
  user: AdminFeedbackUser;
  /** The model that answered; null when the message has no run. */
  modelId: string | null;
  /** For the link into the audited chat view. */
  chatId: string;
  messageId: string;
}

export interface AdminFeedbackTotals {
  up: number;
  down: number;
}

export interface AdminFeedbackList {
  rows: AdminFeedbackRow[];
  /** Ratings matching every filter (the list's length). */
  total: number;
  /** Up and down under every filter but the rating. */
  totals: AdminFeedbackTotals;
  /** The `user` filter's account, when it exists. */
  filterUser: AdminFeedbackUser | null;
  page: number;
  pageSize: number;
  pageCount: number;
}

/** The served model of the rated message's latest run (metadata only). */
const MODEL_OF_MESSAGE = sql<string | null>`(
  select coalesce(
    (select mc.served_model_id from model_call mc
      where mc.run_id = r.id and mc.purpose = 'chat'
      order by mc.kept desc, mc.started_at desc limit 1),
    r.requested_model_id)
  from run r
  where r.assistant_message_id = ${messageFeedback.messageId}
  order by r.started_at desc limit 1)`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOTALS = {
  up: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'up')::int`,
  down: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'down')::int`,
};

/** Every filter but the rating (the totals count both ratings under it). */
function conditions(filters: AdminFeedbackFilters): SQL[] {
  const where: SQL[] = [];
  if (filters.note) {
    where.push(isNotNull(messageFeedback.comment));
  }
  if (filters.user) {
    where.push(eq(messageFeedback.userId, filters.user));
  }
  if (filters.q) {
    const pattern = `%${escapeLike(filters.q)}%`;
    const match = or(ilike(user.name, pattern), ilike(user.email, pattern));
    if (match) {
      where.push(match);
    }
  }
  return where;
}

/**
 * Ratings, newest first, one page, with the up and down totals for the
 * same filters. No audit row (see the module comment).
 */
export async function listAdminFeedback(
  admin: AdminContext,
  filters: AdminFeedbackFilters,
): Promise<AdminFeedbackList> {
  assertAdmin(admin);
  const shared = conditions(filters);
  const listed = filters.rating
    ? [...shared, eq(messageFeedback.rating, filters.rating)]
    : shared;
  const pageSize = filters.pageSize;
  const [rows, [totals], [filterUser]] = await Promise.all([
    db
      .select({
        id: messageFeedback.id,
        rating: messageFeedback.rating,
        comment: messageFeedback.comment,
        createdAt: messageFeedback.createdAt,
        updatedAt: messageFeedback.updatedAt,
        chatId: messageFeedback.chatId,
        messageId: messageFeedback.messageId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        userImage: user.image,
        modelId: MODEL_OF_MESSAGE,
      })
      .from(messageFeedback)
      .innerJoin(user, eq(user.id, messageFeedback.userId))
      .where(and(...listed))
      .orderBy(desc(messageFeedback.createdAt), desc(messageFeedback.id))
      .limit(pageSize)
      .offset((filters.page - 1) * pageSize),
    db
      .select(TOTALS)
      .from(messageFeedback)
      .innerJoin(user, eq(user.id, messageFeedback.userId))
      .where(and(...shared)),
    filters.user
      ? db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            image: user.image,
          })
          .from(user)
          .where(eq(user.id, filters.user))
      : Promise.resolve([]),
  ]);
  const up = Number(totals?.up ?? 0);
  const down = Number(totals?.down ?? 0);
  const total = { up, down, all: up + down }[filters.rating ?? "all"];
  return {
    rows: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      user: {
        id: row.userId,
        name: row.userName,
        email: row.userEmail,
        image: row.userImage,
      },
      modelId: row.modelId,
      chatId: row.chatId,
      messageId: row.messageId,
    })),
    total,
    totals: { up, down },
    filterUser: filterUser ?? null,
    page: filters.page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** How many answers one account rated, up and down (their user page). */
export async function countAdminUserFeedback(
  admin: AdminContext,
  userId: string,
): Promise<AdminFeedbackTotals> {
  assertAdmin(admin);
  if (!UUID.test(userId)) {
    return { up: 0, down: 0 };
  }
  const [row] = await db
    .select(TOTALS)
    .from(messageFeedback)
    .where(eq(messageFeedback.userId, userId));
  return { up: Number(row?.up ?? 0), down: Number(row?.down ?? 0) };
}

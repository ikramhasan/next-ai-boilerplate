import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { attachment, branchAttachment } from "@/db/schema/attachment";
import { chat, chatCompaction, message } from "@/db/schema/chat";
import { LOCALES, type Locale } from "@/i18n/config";
import { getServerTranslator } from "@/i18n/server";
import { textOfParts } from "@/lib/ai/tools/web-urls";
import { attachmentInChat } from "@/lib/attachments/store";
import { isRatableStatus } from "@/lib/feedback/types";
import {
  type BranchTitleFormat,
  branchBase,
  branchTitle,
} from "./branch-title";
import { messagePathIds } from "./chat-store";
import { MAX_TITLE_CHARS } from "./data";
import { attachmentIdsInHistory } from "./request";

/*
 * Branching off a chat: a new chat of the same user holding a copy of the
 * conversation up to one of its answers (docs/architecture.md, "Branching
 * off"). (Not to be confused with a chat's own branches, the versions of an
 * answer: `selectBranch`.)
 *
 * - Parts and summaries are copied inside Postgres, byte for byte: the
 *   thinking in them is signed over everything before it.
 * - Runs, model calls, tool calls and charges are not: the original paid
 *   for them. Copied messages are marked `branched`.
 * - Files are shared with the original (`branch_attachment`).
 */

export type BranchResult =
  | { ok: true; chatId: string }
  /** `not-ready`: the answer is still being written or saved. */
  | { ok: false; reason: "not-found" | "not-ready" };

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const uuid = z.uuid();

/**
 * An answer's actions show a moment before the server has saved it as
 * finished: wait for that save, at most this long.
 */
const SAVE_WAIT_MS = 10_000;
const SAVE_POLL_MS = 150;

const OPENING_CHARS = 60;

async function waitUntilSaved(
  userId: string,
  chatId: string,
  messageId: string,
): Promise<BranchResult | null> {
  const deadline = Date.now() + SAVE_WAIT_MS;
  for (;;) {
    const [row] = await db
      .select({ status: message.status, metadata: message.metadata })
      .from(message)
      .innerJoin(chat, eq(chat.id, message.chatId))
      .where(
        and(
          eq(message.id, messageId),
          eq(message.chatId, chatId),
          eq(message.role, "assistant"),
          eq(chat.userId, userId),
        ),
      );
    if (!row) {
      return { ok: false, reason: "not-found" };
    }
    if (row.status !== "streaming") {
      // The metadata keeps an answer that waited for the user as waiting
      // after they moved on: a copy of it would ask again.
      return isRatableStatus(row.status) &&
        isRatableStatus(row.metadata?.status as string | undefined)
        ? null
        : { ok: false, reason: "not-found" };
    }
    if (Date.now() > deadline) {
      return { ok: false, reason: "not-ready" };
    }
    await new Promise((resolve) => setTimeout(resolve, SAVE_POLL_MS));
  }
}

function titleFormat(locale: Locale): BranchTitleFormat {
  const t = getServerTranslator(locale, "chat");
  return {
    first: (title) => t("branch.title", { title }),
    numbered: (number, title) => t("branch.numberedTitle", { number, title }),
  };
}

/** What a chat without a title is called: how its first message starts. */
async function openingWords(tx: Transaction, messageId: string) {
  const [first] = await tx
    .select({ parts: message.parts })
    .from(message)
    .where(eq(message.id, messageId));
  const text = textOfParts(first?.parts).replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, OPENING_CHARS).join("");
}

async function titleFor(
  tx: Transaction,
  source: { userId: string; title: string | null; firstMessageId: string },
  locale: Locale,
): Promise<string> {
  const title =
    source.title ??
    ((await openingWords(tx, source.firstMessageId)) ||
      getServerTranslator(locale, "chat")("screen.untitled"));
  const base = branchBase(title, LOCALES.map(titleFormat), MAX_TITLE_CHARS);
  // One at a time per user: two branches made at once get two names.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`branch-title:${source.userId}`}, 0))`,
  );
  const similar = await tx
    .select({ title: chat.title })
    .from(chat)
    .where(
      and(
        eq(chat.userId, source.userId),
        sql`position(${base} in ${chat.title}) > 0`,
      ),
    );
  return branchTitle(
    base,
    new Set(similar.map((row) => row.title ?? "")),
    titleFormat(locale),
  );
}

/** Copy the path's messages, summaries and uses of files into `chatId`. */
async function copyPath(
  tx: Transaction,
  source: { chatId: string; userId: string; path: readonly string[] },
  chatId: string,
): Promise<string | null> {
  const copies = source.path.map(() => crypto.randomUUID());
  const map = sql`unnest(
    ${sql.param(source.path)}::uuid[], ${sql.param(copies)}::uuid[]
  ) with ordinality as map(old_id, new_id, position)`;
  await tx.execute(sql`
    insert into ${message}
      (id, chat_id, parent_id, role, parts, metadata, status, created_at)
    select path.new_id, ${chatId}::uuid, path.parent_id, m.role, m.parts,
      (coalesce(m.metadata, '{}'::jsonb) - 'runId') || '{"branched": true}'::jsonb,
      m.status, m.created_at
    from (
      select map.old_id, map.new_id,
        lag(map.new_id) over (order by map.position) as parent_id
      from ${map}
    ) path
    join ${message} m on m.id = path.old_id
  `);
  await tx.execute(sql`
    insert into ${chatCompaction}
      (chat_id, message_id, run_id, model_id, summary, signature, created_at)
    select ${chatId}::uuid, map.new_id, c.run_id, c.model_id, c.summary,
      c.signature, c.created_at
    from ${map}
    join ${chatCompaction} c on c.message_id = map.old_id
  `);
  await shareFiles(tx, source, copies, chatId);
  return copies.at(-1) ?? null;
}

/**
 * The user messages of the path, by the files they carry. A file is linked
 * to the message it was first sent with; an edited version of that message
 * carries it too, and may be the one on the path.
 */
async function carriersOf(tx: Transaction, path: readonly string[]) {
  const rows = await tx
    .select({ id: message.id, parts: message.parts })
    .from(message)
    .where(and(inArray(message.id, [...path]), eq(message.role, "user")));
  return new Map(
    rows.flatMap((row) =>
      attachmentIdsInHistory([row]).map((fileId) => [fileId, row.id] as const),
    ),
  );
}

/** The files of the path's messages, the chat's own or shared with it. */
async function shareFiles(
  tx: Transaction,
  source: { chatId: string; userId: string; path: readonly string[] },
  copies: readonly string[],
  chatId: string,
) {
  const copyOf = new Map(source.path.map((id, index) => [id, copies[index]]));
  const files = await tx
    .select({
      id: attachment.id,
      own: attachment.messageId,
      shared: branchAttachment.messageId,
    })
    .from(attachment)
    .leftJoin(
      branchAttachment,
      and(
        eq(branchAttachment.attachmentId, attachment.id),
        eq(branchAttachment.chatId, source.chatId),
      ),
    )
    .where(
      and(
        eq(attachment.userId, source.userId),
        eq(attachment.status, "ready"),
        attachmentInChat(source.chatId),
      ),
    );
  const carriers = files.length > 0 ? await carriersOf(tx, source.path) : null;
  const uses = files.flatMap((file) => {
    const messageId =
      copyOf.get(file.shared ?? file.own ?? "") ??
      copyOf.get(carriers?.get(file.id) ?? "");
    return messageId ? [{ attachmentId: file.id, chatId, messageId }] : [];
  });
  if (uses.length > 0) {
    await tx.insert(branchAttachment).values(uses);
  }
}

/**
 * Branch off the user's chat at one of its finished answers. Someone
 * else's chat, a missing one and an answer that cannot be branched off are
 * all `not-found`. `locale` words the title.
 */
export async function branchChat(
  userId: string,
  rawChatId: string,
  rawMessageId: string,
  locale: Locale,
): Promise<BranchResult> {
  const parsedChat = uuid.safeParse(rawChatId);
  const parsedMessage = uuid.safeParse(rawMessageId);
  if (!(parsedChat.success && parsedMessage.success)) {
    return { ok: false, reason: "not-found" };
  }
  const sourceId = parsedChat.data.toLowerCase();
  const messageId = parsedMessage.data.toLowerCase();
  const refused = await waitUntilSaved(userId, sourceId, messageId);
  if (refused) {
    return refused;
  }
  return db.transaction(async (tx): Promise<BranchResult> => {
    // Held until the copy is in: deleting the chat waits, then finds which
    // of its files the branch uses.
    const [source] = await tx
      .select()
      .from(chat)
      .where(and(eq(chat.id, sourceId), eq(chat.userId, userId)))
      .for("key share");
    const path = source ? await messagePathIds(sourceId, messageId, tx) : [];
    const [firstMessageId] = path;
    if (!(source && firstMessageId)) {
      return { ok: false, reason: "not-found" };
    }
    const now = new Date();
    const [created] = await tx
      .insert(chat)
      .values({
        userId,
        title: await titleFor(
          tx,
          { userId, title: source.title, firstMessageId },
          locale,
        ),
        modelId: source.modelId,
        effort: source.effort,
        lastMessageAt: now,
        lastReadAt: now,
        branchedFromChatId: sourceId,
        branchedFromMessageId: messageId,
      })
      .returning({ id: chat.id });
    if (!created) {
      throw new Error("The branch was not created.");
    }
    const leaf = await copyPath(
      tx,
      { chatId: sourceId, userId, path },
      created.id,
    );
    await tx
      .update(chat)
      .set({ selectedLeafId: leaf })
      .where(eq(chat.id, created.id));
    return { ok: true, chatId: created.id };
  });
}

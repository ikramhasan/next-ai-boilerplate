import { localOnly, log } from "@/lib/log";
import "server-only";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message } from "@/db/schema/chat";
import { chatShare, chatShareRecipient } from "@/db/schema/share";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import type { MessageKey } from "@/i18n/keys";
import { readAppSettings } from "@/lib/admin/enforcement";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { sendEmail } from "@/lib/email/send";
import { chatSharedTemplate } from "@/lib/email/templates";
import { normalizeShareEmail, normalizeShareEmails } from "./emails";
import { MAX_SHARE_RECIPIENTS, SHARE_INVITES_PER_DAY } from "./limits";
import { shareUrl } from "./links";
import type {
  ChatShareSettings,
  ChatShareState,
  SharedByMeItem,
} from "./types";

/*
 * The owner's side of sharing: the share dialog's data and every change to
 * a share. Every function takes the signed-in user's id (from the session,
 * never the client) and only reads or changes shares of that user's chats:
 * someone else's chat behaves exactly like a missing one.
 *
 * A share is a snapshot of the chat's selected branch (the path `loadChat`
 * shows: `selected_leaf_id` and its ancestors). Taking one (creating the
 * share, or updating it) is refused while an answer is being written and
 * for a chat with nothing on screen. Changes that may create the share
 * lock the chat row first, so concurrent requests for one chat run one
 * after another and end with one share.
 *
 * A link an admin took down (`taken_down_at`) stays the chat's share: every
 * change that would share the chat again, and stopping, is refused.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ShareErrorCode =
  /** The chat does not exist or is someone else's. */
  | "not-found"
  /** The chat is not shared (for changes that need a share). */
  | "not-shared"
  /** An answer is being written: the snapshot would catch it half done. */
  | "busy"
  /** The last answer waits for the owner: what they answer is written into it. */
  | "waiting"
  /** Nothing to share: the chat shows no messages. */
  | "empty"
  /** An admin took this chat's link down (or that of one it branched off). */
  | "removed"
  /** "Anyone with the link" while an admin has public links switched off. */
  | "public-off"
  /** More than `MAX_SHARE_RECIPIENTS` addresses. */
  | "too-many-recipients"
  /** More than `SHARE_INVITES_PER_DAY` invitation emails. */
  | "rate-limited";

/** Each refusal's sentence (`sharing.errors`), with its arguments. */
const MESSAGES: Record<
  ShareErrorCode,
  { key: MessageKey; values?: Record<string, number> }
> = {
  "not-found": { key: "sharing.errors.notFound" },
  "not-shared": { key: "sharing.errors.notShared" },
  busy: { key: "sharing.errors.busy" },
  waiting: { key: "sharing.errors.waiting" },
  empty: { key: "sharing.errors.empty" },
  removed: { key: "sharing.errors.removed" },
  "public-off": { key: "sharing.errors.publicOff" },
  "too-many-recipients": {
    key: "sharing.errors.tooManyRecipients",
    values: { max: MAX_SHARE_RECIPIENTS },
  },
  "rate-limited": { key: "sharing.errors.rateLimited" },
};

/** A refused change; `key` names a sentence safe to show the user. */
export class ShareError extends Error {
  readonly code: ShareErrorCode;
  readonly key: MessageKey;
  readonly values?: Record<string, number>;
  constructor(code: ShareErrorCode) {
    super(code);
    this.name = "ShareError";
    this.code = code;
    this.key = MESSAGES[code].key;
    this.values = MESSAGES[code].values;
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function chatIdOf(chatId: string): string | null {
  return UUID.test(chatId) ? chatId.toLowerCase() : null;
}

/** The owner's chat, locked for this transaction; throws `not-found`. */
async function lockOwnedChat(tx: Tx, userId: string, chatId: string) {
  const id = chatIdOf(chatId);
  const [row] = id
    ? await tx
        .select({
          id: chat.id,
          activeRunId: chat.activeRunId,
          selectedLeafId: chat.selectedLeafId,
        })
        .from(chat)
        .where(and(eq(chat.id, id), eq(chat.userId, userId)))
        .for("update")
    : [];
  if (!row) {
    throw new ShareError("not-found");
  }
  return row;
}

/**
 * The leaf a snapshot taken now would show; throws `busy`, `waiting` or
 * `empty`. An answer that waits for the owner (questions, an approval) goes on
 * in the same message once they answer, so a snapshot of it would show viewers
 * what was written later.
 */
async function currentLeaf(
  tx: Tx,
  row: { activeRunId: string | null; selectedLeafId: string | null },
): Promise<string> {
  if (row.activeRunId !== null) {
    throw new ShareError("busy");
  }
  // `loadChat` shows nothing for a chat without a selected leaf.
  if (row.selectedLeafId === null) {
    throw new ShareError("empty");
  }
  const [leaf] = await tx
    .select({ status: message.status })
    .from(message)
    .where(eq(message.id, row.selectedLeafId));
  if (leaf?.status.startsWith("awaiting-")) {
    throw new ShareError("waiting");
  }
  return row.selectedLeafId;
}

/**
 * Throws `removed` when this chat's link was taken down, or that of a chat
 * it was branched off (a branch holds the same messages, one click away).
 */
async function refuseRemoved(tx: Tx, chatId: string): Promise<void> {
  const found = await tx.execute(sql`
    with recursive origin as (
      select ${chat.id} as id, ${chat.branchedFromChatId} as parent_id, 0 as depth
      from ${chat} where ${chat.id} = ${chatId}
      union all
      select c.id, c.branched_from_chat_id, origin.depth + 1
      from ${chat} c join origin on c.id = origin.parent_id
      where origin.depth < 100
    )
    select 1 from origin
    join ${chatShare} on ${chatShare.chatId} = origin.id
    where ${chatShare.takenDownAt} is not null
    limit 1
  `);
  if (found.rows.length > 0) {
    throw new ShareError("removed");
  }
}

/** The chat's share, created (snapshot = the current leaf) if it has none. */
async function ensureShare(
  tx: Tx,
  owned: Awaited<ReturnType<typeof lockOwnedChat>>,
  userId: string,
) {
  await refuseRemoved(tx, owned.id);
  const [existing] = await tx
    .select({ id: chatShare.id })
    .from(chatShare)
    .where(eq(chatShare.chatId, owned.id));
  if (existing) {
    return existing;
  }
  const [created] = await tx
    .insert(chatShare)
    .values({
      chatId: owned.id,
      userId,
      leafMessageId: await currentLeaf(tx, owned),
    })
    .onConflictDoNothing({ target: chatShare.chatId })
    .returning({ id: chatShare.id });
  if (created) {
    // The insert waits for an admin's decision about this user: look again.
    await refuseRemoved(tx, owned.id);
    return created;
  }
  // Unreachable while the chat row is locked; kept for safety.
  const [raced] = await tx
    .select({ id: chatShare.id })
    .from(chatShare)
    .where(eq(chatShare.chatId, owned.id));
  if (!raced) {
    throw new Error("Share vanished while it was being created.");
  }
  return raced;
}

/**
 * The chat's share as its owner sees it: `{ share: null }` when the chat is
 * not shared, null when the chat is missing or someone else's.
 */
export async function getChatShare(
  userId: string,
  chatId: string,
): Promise<Pick<ChatShareSettings, "share"> | null> {
  const id = chatIdOf(chatId);
  if (!id) {
    return null;
  }
  const [row] = await db
    .select({
      selectedLeafId: chat.selectedLeafId,
      shareId: chatShare.id,
      isPublic: chatShare.isPublic,
      leafMessageId: chatShare.leafMessageId,
      snapshotAt: chatShare.snapshotAt,
      takenDownAt: chatShare.takenDownAt,
    })
    .from(chat)
    .leftJoin(chatShare, eq(chatShare.chatId, chat.id))
    .where(and(eq(chat.id, id), eq(chat.userId, userId)));
  if (!row) {
    return null;
  }
  if (
    row.shareId === null ||
    row.isPublic === null ||
    row.leafMessageId === null ||
    row.snapshotAt === null
  ) {
    return { share: null };
  }
  const recipients = await db
    .select({
      email: chatShareRecipient.email,
      createdAt: chatShareRecipient.createdAt,
      emailedAt: chatShareRecipient.emailedAt,
    })
    .from(chatShareRecipient)
    .where(eq(chatShareRecipient.shareId, row.shareId))
    .orderBy(asc(chatShareRecipient.createdAt), asc(chatShareRecipient.id));
  return {
    share: {
      shareId: row.shareId,
      url: shareUrl(row.shareId),
      isPublic: row.isPublic,
      snapshotAt: row.snapshotAt.toISOString(),
      outdated: row.leafMessageId !== row.selectedLeafId,
      recipients: recipients.map((recipient) => ({
        email: recipient.email,
        invitedAt: recipient.createdAt.toISOString(),
        emailed: recipient.emailedAt !== null,
      })),
      removed: row.takenDownAt !== null,
    },
  };
}

/** The share dialog's data; null when the chat is missing or not theirs. */
export async function getChatShareSettings(
  userId: string,
  chatId: string,
): Promise<ChatShareSettings | null> {
  const [state, settings] = await Promise.all([
    getChatShare(userId, chatId),
    readAppSettings(),
  ]);
  return state && { ...state, publicLinks: settings.publicLinksEnabled };
}

/**
 * "Shared by me": the user's shares, newest first, at most `limit`; `more`
 * when there are others. Who was invited is a count: the dialog names them.
 */
export async function listSharedByMe(
  userId: string,
  limit: number,
): Promise<{ items: SharedByMeItem[]; more: boolean }> {
  const rows = await db
    .select({
      shareId: chatShare.id,
      chatId: chatShare.chatId,
      title: chat.title,
      isPublic: chatShare.isPublic,
      sharedAt: chatShare.createdAt,
      takenDownAt: chatShare.takenDownAt,
      people: sql<number>`(
        select count(*)::int from ${chatShareRecipient}
        where ${chatShareRecipient.shareId} = ${chatShare.id}
      )`,
    })
    .from(chatShare)
    .innerJoin(chat, eq(chat.id, chatShare.chatId))
    .where(eq(chatShare.userId, userId))
    .orderBy(desc(chatShare.createdAt), desc(chatShare.id))
    .limit(limit + 1);
  return {
    items: rows.slice(0, limit).map((row) => ({
      shareId: row.shareId,
      chatId: row.chatId,
      title: row.title,
      url: shareUrl(row.shareId),
      isPublic: row.isPublic,
      people: row.people,
      sharedAt: row.sharedAt.toISOString(),
      removed: row.takenDownAt !== null,
    })),
    more: rows.length > limit,
  };
}

/** `getChatShare` for a chat that must be shared (after a change to it). */
async function requireShareState(
  userId: string,
  chatId: string,
): Promise<ChatShareState> {
  const state = await getChatShare(userId, chatId);
  if (!state) {
    throw new ShareError("not-found");
  }
  if (!state.share) {
    throw new ShareError("not-shared");
  }
  return state.share;
}

/** What the owner sees of the chat's share after a change (null: none). */
async function shareStateOf(
  userId: string,
  chatId: string,
): Promise<ChatShareState | null> {
  const state = await getChatShare(userId, chatId);
  if (!state) {
    throw new ShareError("not-found");
  }
  return state.share;
}

/**
 * The language of each invitation: the invited address's account language
 * when a verified account has that address and saved one, else the
 * sharer's language as the other emails resolve it (the account's, else
 * the browser's). One query whether or not any address has an account, and
 * nothing of it reaches the sharer: only the emails differ.
 */
async function invitationLocales(
  ownerId: string,
  emails: readonly string[],
  requestLocale: Locale,
): Promise<{ sharer: Locale; recipients: Map<string, Locale> }> {
  const rows =
    emails.length === 0
      ? []
      : await db
          .select({ id: user.id, email: user.email, locale: user.locale })
          .from(user)
          .where(
            or(
              eq(user.id, ownerId),
              // Accounts store their address lower-cased, like `emails`:
              // a plain match uses the unique index. One that somehow is
              // not only misses its language (the sharer's is used).
              and(
                inArray(user.email, [...emails]),
                eq(user.emailVerified, true),
              ),
            ),
          );
  const ownerLocale = rows.find((row) => row.id === ownerId)?.locale;
  const recipients = new Map<string, Locale>();
  for (const row of rows) {
    // The owner's own address is never a recipient (`normalizeShareEmails`).
    if (row.id !== ownerId && isLocale(row.locale)) {
      recipients.set(normalizeShareEmail(row.email), row.locale);
    }
  }
  return {
    sharer: isLocale(ownerLocale) ? ownerLocale : requestLocale,
    recipients,
  };
}

/**
 * Invite people by email address: creates the share if the chat has none
 * (a snapshot of the current branch), adds the new addresses (normalised
 * and de-duplicated, leaving out the owner's own and those already
 * invited), then emails each newly added address once.
 *
 * Refused as a whole, with nothing changed, when the chat would have more
 * than `MAX_SHARE_RECIPIENTS` addresses or the invitations would pass the
 * owner's `SHARE_INVITES_PER_DAY` (counted per new address before anything
 * is sent; a refused request is not counted). An email that fails keeps its recipient (access is by address,
 * not by the email; the owner can copy the link): its address is in
 * `failed`. Accounts are looked at only for each email's language
 * (`invitationLocales`), so the result never says whether an address has
 * one.
 */
export async function inviteToShare(
  owner: { id: string; name: string; email: string },
  chatId: string,
  emails: readonly string[],
  /**
   * The sharer's browser language (`getRequestLocale`); the action always
   * passes it.
   */
  requestLocale: Locale = DEFAULT_LOCALE,
): Promise<{ share: ChatShareState; failed: string[] }> {
  const wanted = normalizeShareEmails(emails, owner.email);
  const { shareId, added } = await db.transaction(async (tx) => {
    const owned = await lockOwnedChat(tx, owner.id, chatId);
    const share = await ensureShare(tx, owned, owner.id);
    // The chat row lock also serialises invitations to this share, so the
    // count below cannot be raced past the cap.
    const existing = await tx
      .select({ email: chatShareRecipient.email })
      .from(chatShareRecipient)
      .where(eq(chatShareRecipient.shareId, share.id));
    const invited = new Set(existing.map((row) => row.email));
    const fresh = wanted.filter((email) => !invited.has(email));
    if (existing.length + fresh.length > MAX_SHARE_RECIPIENTS) {
      throw new ShareError("too-many-recipients");
    }
    if (fresh.length === 0) {
      return { shareId: share.id, added: [] };
    }
    const limit = await consumeRateLimit(
      `share-invites:${owner.id}`,
      { window: 24 * 60 * 60, max: SHARE_INVITES_PER_DAY },
      fresh.length,
      // In the transaction: a refused or failed request is not counted.
      tx,
    );
    if (!limit.allowed) {
      throw new ShareError("rate-limited");
    }
    const rows = await tx
      .insert(chatShareRecipient)
      .values(fresh.map((email) => ({ shareId: share.id, email })))
      .onConflictDoNothing()
      .returning({
        id: chatShareRecipient.id,
        email: chatShareRecipient.email,
      });
    return { shareId: share.id, added: rows };
  });

  const locales = await invitationLocales(
    owner.id,
    added.map((recipient) => recipient.email),
    requestLocale,
  );
  const contents = new Map<Locale, ReturnType<typeof chatSharedTemplate>>();
  const contentIn = (locale: Locale) => {
    let content = contents.get(locale);
    if (!content) {
      content = chatSharedTemplate({
        sharerName: owner.name,
        url: shareUrl(shareId),
        locale,
      });
      contents.set(locale, content);
    }
    return content;
  };
  const results = await Promise.allSettled(
    added.map((recipient) =>
      sendEmail(
        recipient.email,
        contentIn(locales.recipients.get(recipient.email) ?? locales.sharer),
      ),
    ),
  );
  const sent: string[] = [];
  const failed: string[] = [];
  for (const [index, result] of results.entries()) {
    const recipient = added[index];
    if (!recipient) {
      continue;
    }
    if (result.status === "fulfilled") {
      sent.push(recipient.id);
    } else {
      failed.push(recipient.email);
      // No address in the log line: the owner sees it in `failed`.
      log.error(
        "[sharing] invitation email failed",
        localOnly(
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
        ),
      );
    }
  }
  if (sent.length > 0) {
    await db
      .update(chatShareRecipient)
      .set({ emailedAt: sql`now()` })
      .where(inArray(chatShareRecipient.id, sent));
  }
  return { share: await requireShareState(owner.id, chatId), failed };
}

/**
 * Take an address off the share (no-op when it is not on it). Returns the
 * share as it is now (null when the chat is not shared).
 */
export async function removeShareRecipient(
  userId: string,
  chatId: string,
  email: string,
): Promise<ChatShareState | null> {
  const id = chatIdOf(chatId);
  if (!id) {
    throw new ShareError("not-found");
  }
  await db.delete(chatShareRecipient).where(
    and(
      eq(chatShareRecipient.email, normalizeShareEmail(email)),
      inArray(
        chatShareRecipient.shareId,
        db
          .select({ id: chatShare.id })
          .from(chatShare)
          .where(and(eq(chatShare.chatId, id), eq(chatShare.userId, userId))),
      ),
    ),
  );
  return shareStateOf(userId, id);
}

/**
 * Open the share to anyone with the link, or back to invited people only.
 * Turning it on creates the share if needed (a snapshot of the current
 * branch); turning it off when the chat is not shared changes nothing.
 * Refused while public links are switched off (turning it off never is).
 */
export async function setSharePublic(
  userId: string,
  chatId: string,
  isPublic: boolean,
): Promise<ChatShareState | null> {
  const id = chatIdOf(chatId);
  if (!id) {
    throw new ShareError("not-found");
  }
  if (isPublic) {
    if (!(await readAppSettings()).publicLinksEnabled) {
      throw new ShareError("public-off");
    }
    await db.transaction(async (tx) => {
      const owned = await lockOwnedChat(tx, userId, id);
      const share = await ensureShare(tx, owned, userId);
      await tx
        .update(chatShare)
        .set({ isPublic: true })
        .where(eq(chatShare.id, share.id));
    });
  } else {
    await db
      .update(chatShare)
      .set({ isPublic: false })
      .where(and(eq(chatShare.chatId, id), eq(chatShare.userId, userId)));
  }
  return shareStateOf(userId, id);
}

/**
 * Move the snapshot to the chat's current branch: viewers see what the
 * owner sees now. Refused while an answer is being written.
 */
export async function updateShareSnapshot(
  userId: string,
  chatId: string,
): Promise<ChatShareState> {
  await db.transaction(async (tx) => {
    const owned = await lockOwnedChat(tx, userId, chatId);
    const [share] = await tx
      .select({ id: chatShare.id })
      .from(chatShare)
      .where(eq(chatShare.chatId, owned.id));
    if (!share) {
      throw new ShareError("not-shared");
    }
    await refuseRemoved(tx, owned.id);
    await tx
      .update(chatShare)
      .set({
        leafMessageId: await currentLeaf(tx, owned),
        snapshotAt: sql`now()`,
      })
      .where(eq(chatShare.id, share.id));
  });
  return requireShareState(userId, chatId);
}

/**
 * Stop sharing: the share and its recipients are deleted, so the link stops
 * working at once and sharing again makes a new link. False when the chat
 * is missing or someone else's. A link that was taken down is refused
 * (`removed`): stopping it would let the chat be shared again.
 */
export async function stopSharing(
  userId: string,
  chatId: string,
): Promise<boolean> {
  const id = chatIdOf(chatId);
  if (!id) {
    return false;
  }
  const [owned] = await db
    .select({ id: chat.id })
    .from(chat)
    .where(and(eq(chat.id, id), eq(chat.userId, userId)));
  if (!owned) {
    return false;
  }
  await db
    .delete(chatShare)
    .where(
      and(
        eq(chatShare.chatId, owned.id),
        eq(chatShare.userId, userId),
        isNull(chatShare.takenDownAt),
      ),
    );
  if ((await getChatShare(userId, owned.id))?.share?.removed) {
    throw new ShareError("removed");
  }
  return true;
}

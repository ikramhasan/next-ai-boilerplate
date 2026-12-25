import "server-only";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { appSetting, userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import { chatShare, chatShareRecipient } from "@/db/schema/share";
import { normalizeShareEmail } from "./emails";
import type { ShareAccess } from "./types";

/*
 * Who may see a share: decided here and nowhere else.
 *
 * - The owner always (they own the chat).
 * - An invited person: signed in, email verified, and their lower-cased
 *   address equals a recipient row. Never a token: forwarding an
 *   invitation gives nobody anything.
 * - Anyone, signed in or not, when the share is public and an admin has not
 *   switched public links off for the whole app.
 *
 * And nobody, the owner included, once an admin took the link down or while
 * the owner is banned: both look exactly like a missing share. Every reader (the shared page, its images,
 * "shared with me") goes through `resolveShareAccess`, or for lists through
 * the SQL fragments below, which are the same predicate.
 */

const SHARE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A share id in its stored form (lower case), or null when malformed. */
export function shareIdOf(value: string): string | null {
  return SHARE_ID.test(value) ? value.toLowerCase() : null;
}

/** Who is looking: the session user, or null for a signed-out visitor. */
export type ShareViewer = {
  id: string;
  email: string;
  emailVerified: boolean;
} | null;

/** A share as its readers need it. Server-only: holds the owner's id. */
export interface ResolvedShare {
  id: string;
  chatId: string;
  ownerId: string;
  ownerName: string;
  chatTitle: string | null;
  leafMessageId: string;
  /** Anyone with the link gets in right now (the app's switch included). */
  isPublic: boolean;
  snapshotAt: Date;
}

/**
 * SQL: the `chat_share` row is in force: not taken down by an admin, and
 * its owner has no active ban (an expired one is none).
 */
export function shareIsLive(): SQL {
  return sql`(${chatShare.takenDownAt} is null and not exists (
    select 1 from ${userBan}
    where ${userBan.userId} = ${chatShare.userId}
      and (${userBan.expiresAt} is null or ${userBan.expiresAt} > now())
  ))`;
}

/** SQL: public links work in this app (the admin's switch; on by default). */
const PUBLIC_LINKS_ON = sql`coalesce((
  select ${appSetting.publicLinksEnabled} from ${appSetting}
  where ${appSetting.id}
), true)`;

/**
 * The address a viewer is matched on, or null when they cannot be an
 * invited person (signed out, or email not verified).
 */
export function invitedEmailOf(viewer: ShareViewer): string | null {
  return viewer?.emailVerified ? normalizeShareEmail(viewer.email) : null;
}

/**
 * The share `shareId` and how `viewer` may see it, or null: a malformed id,
 * a missing share, one that was taken down, a banned owner, or a viewer
 * with no access all look the same. One query.
 */
export async function resolveShareAccess(
  shareId: string,
  viewer: ShareViewer,
): Promise<{ share: ResolvedShare; access: ShareAccess } | null> {
  const id = shareIdOf(shareId);
  if (!id) {
    return null;
  }
  const email = invitedEmailOf(viewer);
  const [row] = await db
    .select({
      id: chatShare.id,
      chatId: chatShare.chatId,
      ownerId: chatShare.userId,
      ownerName: user.name,
      chatTitle: chat.title,
      leafMessageId: chatShare.leafMessageId,
      isPublic: sql<boolean>`(${chatShare.isPublic} and ${PUBLIC_LINKS_ON})`,
      snapshotAt: chatShare.snapshotAt,
      invited:
        email === null
          ? sql<boolean>`false`
          : sql<boolean>`exists (
              select 1 from ${chatShareRecipient}
              where ${chatShareRecipient.shareId} = ${chatShare.id}
                and ${chatShareRecipient.email} = ${email}
            )`,
    })
    .from(chatShare)
    .innerJoin(chat, eq(chat.id, chatShare.chatId))
    .innerJoin(user, eq(user.id, chatShare.userId))
    .where(and(eq(chatShare.id, id), shareIsLive()));
  if (!row) {
    return null;
  }
  const { invited, ...share } = row;
  let access: ShareAccess | null = null;
  if (viewer && viewer.id === share.ownerId) {
    access = "owner";
  } else if (invited === true) {
    access = "invited";
  } else if (share.isPublic) {
    access = "public";
  }
  return access ? { share, access } : null;
}

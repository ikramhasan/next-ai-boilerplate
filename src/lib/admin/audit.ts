import "server-only";
import { sql } from "drizzle-orm";
import type { db } from "@/db/client";
import { adminEvent } from "@/db/schema/admin";
import { CLIENT_IP_HEADER } from "@/lib/auth/client-ip";
import { type AdminContext, authRequestHeaders } from "@/lib/auth/session";

/*
 * The admin audit log (`admin_event`). Rows are only ever inserted, inside
 * the transaction of the change they record (or, for `chat.list` and
 * `chat.view`, before the conversation content they record is read:
 * `src/lib/admin/chats.ts`); the app has no code that updates or deletes
 * them. Details hold no secrets and no conversation content.
 */

export type AdminAction =
  | "chat.list"
  | "chat.view"
  | "user.ban"
  | "user.unban"
  | "user.revoke_sessions"
  | "user.spend_cap"
  | "user.credit_adjust"
  | "settings.signups_enabled"
  | "settings.chat_enabled"
  | "settings.public_links_enabled"
  | "settings.credit_markup"
  | "settings.signup_credits"
  | "announcement.publish"
  | "announcement.end"
  | "waitlist.invite"
  | "waitlist.remove"
  | "email_domain.set"
  | "email_domain.remove"
  | "settings.referrals_enabled"
  | "settings.referral_terms"
  | "referral.approve"
  | "referral.reject"
  | "gift.create"
  | "gift.end"
  | "share.take_down"
  | "share.restore"
  | "share.dismiss_reports";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Where the request came from: our own client-IP header, the user agent. */
export interface RequestOrigin {
  ip: string | null;
  userAgent: string | null;
}

/** Read before the transaction opens (headers are request data). */
export async function requestOrigin(): Promise<RequestOrigin> {
  const headers = await authRequestHeaders();
  return {
    ip: headers.get(CLIENT_IP_HEADER),
    userAgent: headers.get("user-agent")?.slice(0, 512) ?? null,
  };
}

export async function insertAdminEvent(
  tx: Transaction,
  event: {
    admin: AdminContext;
    origin: RequestOrigin;
    action: AdminAction;
    target?: { id: string; email: string } | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(adminEvent).values({
    // Now, not when the transaction began: changes to one account wait for
    // each other's row lock, and the log must keep the order they ran in.
    createdAt: sql`clock_timestamp()`,
    actorUserId: event.admin.user.id,
    actorLabel: event.admin.user.email,
    action: event.action,
    targetUserId: event.target?.id ?? null,
    targetEmail: event.target?.email ?? null,
    details: event.details ?? null,
    ip: event.origin.ip,
    userAgent: event.origin.userAgent,
  });
}

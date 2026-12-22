import { localOnly, log } from "@/lib/log";
import "server-only";
import { db } from "@/db/client";
import { authEvent } from "@/db/schema/auth";
import { track } from "@/lib/analytics/server";
import { CLIENT_IP_HEADER } from "@/lib/auth/client-ip";

export type AuthEventType =
  | "sign_up"
  | "sign_in"
  | "sign_in_failed"
  | "sign_out"
  | "two_factor_failed"
  | "password_changed"
  | "password_reset"
  | "email_verified"
  | "email_change_requested"
  | "email_changed"
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "backup_codes_regenerated"
  | "passkey_added"
  | "passkey_removed"
  | "session_revoked"
  | "sessions_revoked"
  | "reauthenticated"
  | "admin_verified"
  | "admin_verification_failed"
  | "avatar_changed"
  | "account_deleted";

type Detail = Record<string, string | number | boolean | null>;

/**
 * Append one row to the `auth_event` audit log. Never pass passwords, tokens,
 * codes, secrets or email addresses in `detail`. The IP comes only from our
 * sanitized client-IP header (see `client-ip.ts`), never from forwarded
 * headers. Never throws: a failed audit write is logged, not surfaced.
 */
type AuthEventInput = {
  type: AuthEventType;
  userId?: string | null;
  headers?: Headers | null;
  detail?: Detail;
};

/**
 * The row for an event, for a caller that must insert it in its own
 * transaction (an event that decides something later, like the email
 * change's cooldown, must not be lost).
 */
export function authEventValues(event: AuthEventInput) {
  return {
    type: event.type,
    userId: event.userId ?? null,
    ipAddress: event.headers?.get(CLIENT_IP_HEADER) ?? null,
    userAgent: event.headers?.get("user-agent")?.slice(0, 512) ?? null,
    detail: event.detail ?? null,
  };
}

export async function recordAuthEvent(event: AuthEventInput): Promise<void> {
  try {
    await db.insert(authEvent).values(authEventValues(event));
    if (event.userId) {
      track(event.userId, "account_event", { type: event.type });
    }
  } catch (error) {
    log.error(
      "[auth] failed to record audit event",
      event.type,
      localOnly(error instanceof Error ? error.message : String(error)),
    );
  }
}

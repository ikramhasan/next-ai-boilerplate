import "server-only";
import { db } from "@/db/client";
import { authEvent } from "@/db/schema/auth";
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
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "backup_codes_regenerated"
  | "passkey_added"
  | "passkey_removed"
  | "session_revoked"
  | "sessions_revoked"
  | "reauthenticated"
  | "avatar_changed"
  | "account_deleted";

type Detail = Record<string, string | number | boolean | null>;

/**
 * Append one row to the `auth_event` audit log. Never pass passwords, tokens,
 * codes, secrets or email addresses in `detail`. The IP comes only from our
 * sanitized client-IP header (see `client-ip.ts`), never from forwarded
 * headers. Never throws: a failed audit write is logged, not surfaced.
 */
export async function recordAuthEvent(event: {
  type: AuthEventType;
  userId?: string | null;
  headers?: Headers | null;
  detail?: Detail;
}): Promise<void> {
  try {
    const userAgent = event.headers?.get("user-agent")?.slice(0, 512) ?? null;
    await db.insert(authEvent).values({
      type: event.type,
      userId: event.userId ?? null,
      ipAddress: event.headers?.get(CLIENT_IP_HEADER) ?? null,
      userAgent,
      detail: event.detail ?? null,
    });
  } catch (error) {
    console.error(
      "[auth] failed to record audit event",
      event.type,
      error instanceof Error ? error.message : error,
    );
  }
}

"use server";

import { isAPIError } from "better-auth/api";
import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { recordAuthEvent } from "@/lib/auth/audit";
import { getAuth } from "@/lib/auth/auth";
import { removeUserAvatar } from "@/lib/auth/avatar";
import {
  markSessionReauthenticated,
  revokeOtherUserSessions,
  revokeUserSession,
} from "@/lib/auth/data";
import { authRequestHeaders, getCurrentSession } from "@/lib/auth/session";
import { forgetAlertedDevices } from "@/lib/auth/sign-in-devices";

/*
 * Server actions for auth and settings. Each one re-checks the session
 * (actions are public POST endpoints), validates its input with zod, and
 * only touches the caller's own rows.
 */

/**
 * Revoke this device's session and clear its cookie. Callers then do a full
 * page load to the sign-in page (see `SignOutButton`), so no signed-in
 * content survives in the client router's cache.
 */
export async function signOut(): Promise<void> {
  try {
    await getAuth().api.signOut({ headers: await authRequestHeaders() });
  } catch {
    // Already signed out (or the session expired): nothing to revoke.
  }
}

const passwordSchema = z.object({
  password: z
    .string()
    .min(1, messageKey("settings.errors.enterPassword"))
    .max(256),
});

/**
 * Re-enter the password to unlock passkey changes and admin actions for 10
 * minutes ("sudo mode", see `src/lib/auth/sudo.ts`).
 */
export async function confirmPassword(input: unknown): Promise<ActionResult> {
  return runAction(
    passwordSchema,
    input,
    async ({ password }, user) => {
      const headers = await authRequestHeaders();
      try {
        await getAuth().api.verifyPassword({ body: { password }, headers });
      } catch (error) {
        if (isAPIError(error)) {
          throw new ActionError(400, "settings.errors.wrongPassword");
        }
        throw error;
      }
      const current = await getCurrentSession();
      if (
        !(
          current &&
          (await markSessionReauthenticated(user.id, current.session.id))
        )
      ) {
        throw new ActionError(403, "errors.sessionEnded");
      }
      await recordAuthEvent({
        type: "reauthenticated",
        userId: user.id,
        headers,
      });
      return null;
    },
    { rateLimit: { name: "confirm-password", window: 15 * 60, max: 5 } },
  );
}

const sessionIdSchema = z.object({ sessionId: z.uuid() });

/** Sign out one of your other devices. */
export async function revokeSession(input: unknown): Promise<ActionResult> {
  return runAction(
    sessionIdSchema,
    input,
    async ({ sessionId }, user) => {
      const current = await getCurrentSession();
      if (current?.session.id === sessionId) {
        throw new ActionError(400, "settings.errors.useSignOut");
      }
      if (!(await revokeUserSession(user.id, sessionId))) {
        throw new ActionError(400, "settings.errors.sessionAlreadyEnded");
      }
      await recordAuthEvent({
        type: "session_revoked",
        userId: user.id,
        headers: await authRequestHeaders(),
      });
      return null;
    },
    { rateLimit: { name: "revoke-session", window: 60, max: 30 } },
  );
}

/** Sign out every device except this one. */
export async function revokeOtherSessions(
  input: unknown,
): Promise<ActionResult<{ revoked: number }>> {
  return runAction(
    z.object({}).strict(),
    input ?? {},
    async (_data, user) => {
      const current = await getCurrentSession();
      if (!current) {
        throw new ActionError(403, "errors.sessionEnded");
      }
      const revoked = await revokeOtherUserSessions(
        user.id,
        current.session.id,
      );
      const headers = await authRequestHeaders();
      await forgetAlertedDevices(user.id, headers);
      await recordAuthEvent({
        type: "sessions_revoked",
        userId: user.id,
        headers,
        detail: { count: revoked },
      });
      return { revoked };
    },
    { rateLimit: { name: "revoke-sessions", window: 60, max: 10 } },
  );
}

/** Remove your profile photo. */
export async function removeAvatar(input: unknown): Promise<ActionResult> {
  return runAction(
    z.object({}).strict(),
    input ?? {},
    async (_data, user) => {
      await removeUserAvatar(user.id);
      await recordAuthEvent({
        type: "avatar_changed",
        userId: user.id,
        headers: await authRequestHeaders(),
        detail: { removed: true },
      });
      return null;
    },
    { rateLimit: { name: "avatar", window: 60 * 60, max: 30 } },
  );
}

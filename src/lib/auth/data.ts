import "server-only";
import { and, desc, eq, gt, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { account, passkey, session, signInDevice } from "@/db/schema/auth";

/*
 * Data access for the signed-in user's own auth records. Every function
 * takes the user id from the session (`requireUser()` / `requireApiUser()`)
 * and filters by it, so a client-supplied id can only ever match the
 * caller's own rows.
 */

export type ActiveSession = {
  id: string;
  createdAt: Date;
  lastActiveAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

export async function listUserSessions(
  userId: string,
  currentSessionId: string,
): Promise<ActiveSession[]> {
  const rows = await db
    .select({
      id: session.id,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.updatedAt))
    .limit(100);
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt,
    lastActiveAt: row.updatedAt,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    current: row.id === currentSessionId,
  }));
}

/**
 * Revoke one of the user's sessions. False if it is not theirs. Its device
 * is no longer recognized: signing in there again is a new sign-in.
 */
export async function revokeUserSession(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const [found] = await db
    .select({ deviceId: session.deviceId })
    .from(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
  if (!found) {
    return false;
  }
  return db.transaction(async (tx) => {
    // The device first, as everywhere (`sign-in-devices.ts`).
    if (found.deviceId) {
      await tx
        .update(signInDevice)
        .set({ tokenHash: null })
        .where(eq(signInDevice.id, found.deviceId));
    }
    const deleted = await tx
      .delete(session)
      .where(and(eq(session.id, sessionId), eq(session.userId, userId)))
      .returning({ id: session.id });
    return deleted.length > 0;
  });
}

/** Revoke every session of the user except `keepSessionId`. */
export async function revokeOtherUserSessions(
  userId: string,
  keepSessionId: string,
): Promise<number> {
  const deleted = await db
    .delete(session)
    .where(and(eq(session.userId, userId), ne(session.id, keepSessionId)))
    .returning({ id: session.id });
  return deleted.length;
}

/** Mark the session as just re-authenticated (see `sudo.ts`). */
export async function markSessionReauthenticated(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const updated = await db
    .update(session)
    .set({ reauthenticatedAt: new Date() })
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)))
    .returning({ id: session.id });
  return updated.length > 0;
}

export type UserPasskey = {
  id: string;
  name: string | null;
  createdAt: Date | null;
  deviceType: string;
  backedUp: boolean;
};

export async function listUserPasskeys(userId: string): Promise<UserPasskey[]> {
  return db
    .select({
      id: passkey.id,
      name: passkey.name,
      createdAt: passkey.createdAt,
      deviceType: passkey.deviceType,
      backedUp: passkey.backedUp,
    })
    .from(passkey)
    .where(eq(passkey.userId, userId))
    .orderBy(desc(passkey.createdAt))
    .limit(50);
}

/** Whether the user can sign in with a password (a credential account). */
export async function userHasPassword(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        eq(account.providerId, "credential"),
        isNotNull(account.password),
      ),
    )
    .limit(1);
  return Boolean(row);
}

import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import { db } from "@/db/client";
import { passkey } from "@/db/schema/auth";
import type { ActionResult } from "@/lib/auth/action";
import {
  finishAdminVerification,
  startAdminVerification,
} from "@/lib/auth/admin-verification-actions";
import { BASE } from "./auth-harness";
import { SoftAuthenticator } from "./soft-authenticator";

/*
 * The admin area needs a passkey check on the session every 15 minutes
 * (`src/lib/auth/admin-verification.ts`). For tests that act as an admin:
 * give the account a passkey and pass the check on the session the mocked
 * `next/headers` currently holds, through the real actions.
 */

export const RP_ID = new URL(BASE).hostname;

/** The check, answered by `authenticator`: the finishing action's result. */
export async function passAdminCheck(
  authenticator: SoftAuthenticator,
  { userVerified = true } = {},
): Promise<ActionResult> {
  const start = await startAdminVerification();
  if (!start.ok) {
    throw new Error(`startAdminVerification: ${start.error}`);
  }
  return finishAdminVerification({
    response: authenticator.authenticate(start.data, { userVerified }),
  });
}

const authenticators = new Map<string, SoftAuthenticator>();

/** A passkey for `userId` (stored if missing), then the check. */
export async function unlockAdmin(userId: string): Promise<SoftAuthenticator> {
  let authenticator = authenticators.get(userId);
  if (!authenticator) {
    authenticator = new SoftAuthenticator(BASE, RP_ID);
    authenticators.set(userId, authenticator);
  }
  const row = authenticator.passkeyRow(userId);
  const [stored] = await db
    .select({ id: passkey.id })
    .from(passkey)
    .where(
      and(
        eq(passkey.userId, userId),
        eq(passkey.credentialID, row.credentialID),
      ),
    );
  if (!stored) {
    await db.insert(passkey).values(row);
  }
  expect(await passAdminCheck(authenticator)).toEqual({ ok: true, data: null });
  return authenticator;
}

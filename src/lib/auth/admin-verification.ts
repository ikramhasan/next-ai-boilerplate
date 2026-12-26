import "server-only";
import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  generateAuthenticationOptions,
  type PublicKeyCredentialRequestOptionsJSON,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { admin, adminVerification } from "@/db/schema/admin";
import { passkey, user } from "@/db/schema/auth";
import { env } from "@/env";
import { cookiesIn, giveAdminProof, provenAt } from "@/lib/auth/admin-proof";
import {
  type PasskeyChangeRule,
  passkeyChangeRule,
} from "@/lib/auth/admin-status";

/*
 * The passkey check that opens the admin area to one session for
 * `ADMIN_VERIFICATION_WINDOW_MS` (`admin-status.ts`, decided in
 * `session.ts`). The only writer of `admin_verification`.
 *
 * Our own ceremony, not Better Auth's passkey sign-in: that one mints a new
 * session, and nothing may mint a session from an existing one. Here the
 * challenge is bound to the session that asked (single use, five minutes),
 * only the session user's own passkeys are offered and accepted, and the
 * authenticator must verify the person holding it (PIN or biometric, the UV
 * flag), as for a passkey sign-in (`auth.ts`).
 *
 * A passkey is only as strong as the way it was added, so an admin
 * account's passkeys change only through this module's rule
 * (`passkeyChangeRuleFor`, enforced in `security-plugin.ts`): with a
 * passkey already, only a session that just passed this check; the first
 * one only after the password and the two-factor code were proved on the
 * session (`stampAdminEnrolment`). Both stamps count only in the browser that
 * gave the proof (`admin-proof.ts`).
 */

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** How long the browser waits for the authenticator. */
const CEREMONY_TIMEOUT_MS = 60 * 1000;

/** The relying party: the same origin and id the passkey plugin uses. */
function relyingParty() {
  const url = new URL(env.BETTER_AUTH_URL);
  return { origin: url.origin, rpID: url.hostname };
}

function transportsOf(value: string | null) {
  return value
    ? (value.split(",") as AuthenticatorTransportFuture[])
    : undefined;
}

/**
 * A challenge for the session user's passkeys, stored on the session
 * (replacing any earlier one). Null when the user has no passkey.
 */
export async function createAdminChallenge(
  userId: string,
  sessionId: string,
): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const keys = await db
    .select({
      credentialID: passkey.credentialID,
      transports: passkey.transports,
    })
    .from(passkey)
    .where(eq(passkey.userId, userId));
  if (keys.length === 0) {
    return null;
  }
  const options = await generateAuthenticationOptions({
    rpID: relyingParty().rpID,
    userVerification: "required",
    timeout: CEREMONY_TIMEOUT_MS,
    allowCredentials: keys.map((key) => ({
      id: key.credentialID,
      transports: transportsOf(key.transports),
    })),
  });
  const challengeExpiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  await db
    .insert(adminVerification)
    .values({
      sessionId,
      userId,
      challenge: options.challenge,
      challengeExpiresAt,
    })
    .onConflictDoUpdate({
      target: adminVerification.sessionId,
      set: { challenge: options.challenge, challengeExpiresAt },
      setWhere: eq(adminVerification.userId, userId),
    });
  return options;
}

/** Takes the session's waiting challenge (single use), if still valid. */
async function takeChallenge(
  userId: string,
  sessionId: string,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        challenge: adminVerification.challenge,
        expiresAt: adminVerification.challengeExpiresAt,
      })
      .from(adminVerification)
      .where(
        and(
          eq(adminVerification.sessionId, sessionId),
          eq(adminVerification.userId, userId),
        ),
      )
      .for("update");
    if (!row?.challenge) {
      return null;
    }
    await tx
      .update(adminVerification)
      .set({ challenge: null, challengeExpiresAt: null })
      .where(eq(adminVerification.sessionId, sessionId));
    const valid =
      row.expiresAt !== null && row.expiresAt.getTime() > Date.now();
    return valid ? row.challenge : null;
  });
}

/**
 * Checks the browser's answer to the session's challenge. On success the
 * session's admin area is open from now (`verified_at`) and the passkey's
 * counter moves on. Any failure (no challenge, an expired one, another
 * user's passkey, no user verification, a bad signature) is `false`.
 */
export async function verifyAdminAssertion(
  userId: string,
  sessionId: string,
  response: AuthenticationResponseJSON,
): Promise<boolean> {
  const challenge = await takeChallenge(userId, sessionId);
  if (!challenge) {
    return false;
  }
  const [key] = await db
    .select()
    .from(passkey)
    .where(
      and(eq(passkey.credentialID, response.id), eq(passkey.userId, userId)),
    );
  if (!key) {
    return false;
  }
  const { origin, rpID } = relyingParty();
  let newCounter: number;
  try {
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: key.credentialID,
        publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64")),
        counter: key.counter,
        transports: transportsOf(key.transports),
      },
      requireUserVerification: true,
    });
    if (!verification.verified) {
      return false;
    }
    newCounter = verification.authenticationInfo.newCounter;
  } catch {
    return false;
  }
  const verifiedAt = new Date();
  const opened = await db.transaction(async (tx) => {
    // Never backwards: another session may have moved it on meanwhile.
    await tx
      .update(passkey)
      .set({ counter: sql`greatest(${passkey.counter}, ${newCounter})` })
      .where(and(eq(passkey.id, key.id), eq(passkey.userId, userId)));
    // The session may have ended meanwhile (its row cascades): no stamp.
    const stamped = await tx
      .update(adminVerification)
      .set({ verifiedAt })
      .where(
        and(
          eq(adminVerification.sessionId, sessionId),
          eq(adminVerification.userId, userId),
        ),
      )
      .returning({ sessionId: adminVerification.sessionId });
    return stamped.length === 1;
  });
  if (opened) {
    await giveAdminProof("verified", sessionId, verifiedAt);
  }
  return opened;
}

/**
 * The session proved the password and the two-factor code to add the
 * account's first passkey (`confirmAdminEnrolment`), from now.
 */
export async function stampAdminEnrolment(
  userId: string,
  sessionId: string,
): Promise<void> {
  const now = new Date();
  await db
    .insert(adminVerification)
    .values({ sessionId, userId, enrolmentConfirmedAt: now })
    .onConflictDoUpdate({
      target: adminVerification.sessionId,
      set: { enrolmentConfirmedAt: now },
      setWhere: eq(adminVerification.userId, userId),
    });
  await giveAdminProof("enrolment", sessionId, now);
}

/** May this request's session add or remove one of its user's passkeys? */
export async function passkeyChangeRuleFor(
  userId: string,
  sessionId: string,
  headers: Headers | null,
): Promise<PasskeyChangeRule> {
  const [row] = await db
    .select({
      inAdminTable: sql<boolean>`${admin.userId} is not null`,
      hasPasskey: sql<boolean>`exists (select 1 from ${passkey} where ${passkey.userId} = ${user.id})`,
      verifiedAt: adminVerification.verifiedAt,
      enrolmentConfirmedAt: adminVerification.enrolmentConfirmedAt,
    })
    .from(user)
    .leftJoin(admin, eq(admin.userId, user.id))
    .leftJoin(
      adminVerification,
      and(
        eq(adminVerification.sessionId, sessionId),
        eq(adminVerification.userId, user.id),
      ),
    )
    .where(eq(user.id, userId));
  const cookieOf = cookiesIn(headers);
  return passkeyChangeRule({
    inAdminTable: row?.inAdminTable === true,
    hasPasskey: row?.hasPasskey === true,
    verifiedAt: provenAt(
      cookieOf,
      "verified",
      sessionId,
      row?.verifiedAt ?? null,
    ),
    enrolmentConfirmedAt: provenAt(
      cookieOf,
      "enrolment",
      sessionId,
      row?.enrolmentConfirmedAt ?? null,
    ),
  });
}

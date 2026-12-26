import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseCookies } from "better-auth/cookies";
import { cookies } from "next/headers";
import { env } from "@/env";
import {
  ADMIN_ENROLMENT_WINDOW_MS,
  ADMIN_VERIFICATION_WINDOW_MS,
} from "@/lib/auth/admin-status";

/*
 * What ties an admin's proof to the browser that gave it. The proofs
 * themselves are stamped on the session (`admin_verification`), and a stolen
 * session cookie is the same session: without more, whoever holds one is let
 * in the moment the admin answers the passkey check, or may add a passkey of
 * their own while the admin adds theirs. So the browser that answered gets a
 * cookie only this server can make, for that session and that very moment,
 * and a stamp counts only next to its cookie. A session cookie stolen before
 * the proof never comes with it.
 *
 * The cookie grants nothing by itself: session, admin row, two-factor and
 * the stamp's age are all still read from Postgres.
 */

/** `verified`: the passkey check. `enrolment`: password and code. */
export type AdminProof = "verified" | "enrolment";

const PROOFS: Record<AdminProof, { cookie: string; windowMs: number }> = {
  verified: {
    cookie: "app.admin_verified",
    windowMs: ADMIN_VERIFICATION_WINDOW_MS,
  },
  enrolment: {
    cookie: "app.admin_enrolment",
    windowMs: ADMIN_ENROLMENT_WINDOW_MS,
  },
};

function signedProof(proof: AdminProof, sessionId: string, at: Date): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`admin-proof:${proof}:${sessionId}:${at.getTime()}`)
    .digest("base64url");
}

/** Gives the browser that sent this request its cookie for a new stamp. */
export async function giveAdminProof(
  proof: AdminProof,
  sessionId: string,
  at: Date,
): Promise<void> {
  const { cookie, windowMs } = PROOFS[proof];
  (await cookies()).set(cookie, signedProof(proof, sessionId, at), {
    path: "/",
    maxAge: windowMs / 1000,
    sameSite: "lax",
    httpOnly: true,
    secure: env.BETTER_AUTH_URL.startsWith("https:"),
  });
}

/** A cookie of the request, by name. */
export type SentCookies = (name: string) => string | undefined;

/**
 * The current request's. A server action that gives the proof has the open
 * page rendered again in its answer, and only `cookies()` knows the new
 * cookie then: `headers()` still has the old ones, and the page would send
 * the admin who just passed the check back to it.
 */
export async function currentCookies(): Promise<SentCookies> {
  const jar = await cookies();
  return (name) => jar.get(name)?.value;
}

/** Those in `headers`, where there is no `next/headers` (the proxy). */
export function cookiesIn(headers: Headers | null): SentCookies {
  const sent = parseCookies(headers?.get("cookie") ?? "");
  return (name) => sent.get(name);
}

/** `at` when the request comes from the browser that gave the proof, else null. */
export function provenAt(
  cookieOf: SentCookies,
  proof: AdminProof,
  sessionId: string,
  at: Date | null,
): Date | null {
  const sent = cookieOf(PROOFS[proof].cookie);
  if (!(sent && at)) {
    return null;
  }
  const given = Buffer.from(sent);
  const expected = Buffer.from(signedProof(proof, sessionId, at));
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? at
    : null;
}

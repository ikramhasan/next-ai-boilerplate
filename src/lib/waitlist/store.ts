import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { waitlistEntry } from "@/db/schema/waitlist";
import { env } from "@/env";
import type { Locale } from "@/i18n/config";
import { readAppSettings } from "@/lib/admin/enforcement";
import { mailboxOf } from "@/lib/auth/mailbox";
import { normalizeWaitlistEmail } from "./email";

/*
 * The waitlist's public side (AGENTS.md "Waitlist"): joining, the question
 * every way of creating an account asks (`mayCreateAccount`), and reading
 * an invitation link. Admin reads and changes live in `src/lib/admin/`.
 */

/**
 * Add an address, or do nothing when it is already there (invited or
 * not) or an account already has it: the caller answers the same either
 * way, so the request says nothing about who else has joined, and nobody
 * can list an existing user's address as having come through the list.
 */
export async function joinWaitlist(input: {
  email: string;
  locale: Locale;
  /** The invite code the visitor came with, if any. */
  referralCode?: string | null;
}): Promise<void> {
  const email = normalizeWaitlistEmail(input.email);
  await db.execute(sql`
    insert into ${waitlistEntry} (email, locale, referral_code)
    select ${email}, ${input.locale}, ${input.referralCode ?? null}::text
    where not exists (select 1 from ${user}
      where ${user.email} = ${email} or ${user.mailbox} = ${mailboxOf(email)})
    on conflict (email) do nothing`);
}

/** Whether an admin has invited this address. */
async function isInvitedEmail(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: waitlistEntry.id })
    .from(waitlistEntry)
    .where(
      and(
        eq(waitlistEntry.email, normalizeWaitlistEmail(email)),
        isNotNull(waitlistEntry.invitedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * The one rule for creating an account, asked by every way of creating
 * one (`/api/sign-up`, `security-plugin.ts`, and `auth.ts`'s user-create
 * hook, which every method ends in): sign-ups are open, or this address
 * was invited. Read per call; no cache.
 */
export async function mayCreateAccount(email: unknown): Promise<boolean> {
  if ((await readAppSettings()).signupsEnabled) {
    return true;
  }
  return typeof email === "string" && (await isInvitedEmail(email));
}

/** The SHA-256 a token is stored as. */
function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** A new invitation token and the hash to store. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashInviteToken(token) };
}

/** The link an invitation email carries. */
export function invitationUrl(token: string): string {
  const url = new URL("/sign-up", env.BETTER_AUTH_URL);
  url.searchParams.set("invite", token);
  return url.toString();
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The invited address behind a link's token, or null (malformed, replaced
 * by a newer invitation, or removed). Only fills in the sign-up form.
 */
export async function readInvitation(
  token: unknown,
): Promise<{ email: string } | null> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) {
    return null;
  }
  const [row] = await db
    .select({ email: waitlistEntry.email })
    .from(waitlistEntry)
    .where(eq(waitlistEntry.inviteTokenHash, hashInviteToken(token)))
    .limit(1);
  return row ?? null;
}

/** A deleted account's entry goes with it (`auth.ts`'s `afterDelete`). */
export async function deleteWaitlistEntryOf(email: string): Promise<void> {
  await db
    .delete(waitlistEntry)
    .where(eq(waitlistEntry.email, normalizeWaitlistEmail(email)));
}

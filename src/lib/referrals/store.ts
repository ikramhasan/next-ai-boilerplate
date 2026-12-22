import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { referral, referralCode } from "@/db/schema/referral";
import { waitlistEntry } from "@/db/schema/waitlist";
import { env } from "@/env";
import { readAppSettings } from "@/lib/admin/enforcement";
import { resolveClientIp } from "@/lib/auth/client-ip";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { billingEnabled } from "@/lib/billing/config";
import { mailboxHadAccount } from "@/lib/credits/mailbox-claim";
import { log } from "@/lib/log";
import { normalizeWaitlistEmail } from "@/lib/waitlist/email";
import {
  normalizeReferralCode,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  referralCodeOfCookies,
} from "./code";
import { MAX_REFERRER_NAME_CHARS, REFERRAL_LOOKUPS_PER_IP } from "./limits";

/*
 * Who invited whom (AGENTS.md "Referrals"): a user's code, whose code a
 * visitor holds, and the one row written when an account is created with
 * it. Rewards are for subscribing, so without billing there are none.
 */

/** Read per call; no cache. */
export async function referralsEnabled(): Promise<boolean> {
  return billingEnabled() && (await readAppSettings()).referralsEnabled;
}

function newCode(): string {
  return Array.from(
    { length: REFERRAL_CODE_LENGTH },
    () => REFERRAL_CODE_ALPHABET[randomInt(REFERRAL_CODE_ALPHABET.length)],
  ).join("");
}

const MAX_CODE_TRIES = 5;

/**
 * The user's code, made on first use. Two first uses at once agree.
 * @public Shown on the referrals page, which comes next.
 */
export async function getReferralCode(userId: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_CODE_TRIES; attempt += 1) {
    const [held] = await db
      .select({ code: referralCode.code })
      .from(referralCode)
      .where(eq(referralCode.userId, userId));
    if (held) {
      return held.code;
    }
    // Lost to a first use elsewhere, or someone has the code: look again.
    await db
      .insert(referralCode)
      .values({ userId, code: newCode() })
      .onConflictDoNothing();
  }
  throw new Error("No free referral code found.");
}

export interface Referrer {
  id: string;
  /** Their first name only: anyone with the link reads it. */
  firstName: string;
}

/** Whose code it is; null for an unknown one and a suspended account's. */
async function referrerOf(code: string): Promise<Referrer | null> {
  const [row] = await db
    .select({ id: user.id, name: user.name })
    .from(referralCode)
    .innerJoin(user, eq(user.id, referralCode.userId))
    .leftJoin(
      userBan,
      and(
        eq(userBan.userId, user.id),
        or(isNull(userBan.expiresAt), gt(userBan.expiresAt, sql`now()`)),
      ),
    )
    .where(and(eq(referralCode.code, code), isNull(userBan.userId)));
  if (!row) {
    return null;
  }
  const [first = ""] = row.name.trim().split(/\s+/);
  return {
    id: row.id,
    firstName: [...first].slice(0, MAX_REFERRER_NAME_CHARS).join(""),
  };
}

/**
 * Whose code a visitor opened or typed, limited per client. Null also when
 * referrals are off or the client looked up too many.
 */
export async function lookUpReferrer(
  value: unknown,
  headers: Headers,
): Promise<Referrer | null> {
  const code = normalizeReferralCode(value);
  if (!(code && (await referralsEnabled()))) {
    return null;
  }
  const ip = resolveClientIp(headers, env.TRUST_CLOUDFLARE_PROXY);
  const { allowed } = await consumeRateLimit(
    `referral-code:${ip ?? "unknown"}`,
    REFERRAL_LOOKUPS_PER_IP,
  );
  return allowed ? referrerOf(code) : null;
}

/** The code remembered with a waitlist entry, for a sign-up weeks later. */
async function codeOfWaitlist(email: string): Promise<string | null> {
  const [row] = await db
    .select({ code: waitlistEntry.referralCode })
    .from(waitlistEntry)
    .where(eq(waitlistEntry.email, normalizeWaitlistEmail(email)));
  return row?.code ?? null;
}

/**
 * Record who invited an account that was just created, by any method: the
 * code its browser carries, else the one it joined the waitlist with. Only
 * someone new counts: a mailbox that had an account before is not. Never
 * throws: a sign-up does not fail over it.
 */
export async function recordReferral(
  invitee: { id: string; email: string },
  headers: Headers | null | undefined,
): Promise<void> {
  try {
    const code =
      referralCodeOfCookies(headers?.get("cookie") ?? null) ??
      (await codeOfWaitlist(invitee.email));
    if (!(code && (await referralsEnabled()))) {
      return;
    }
    const referrer = await referrerOf(code);
    if (!referrer || (await mailboxHadAccount(invitee.email))) {
      return;
    }
    await db
      .insert(referral)
      .values({ referrerId: referrer.id, inviteeId: invitee.id })
      .onConflictDoNothing();
  } catch (error) {
    log.error("[referrals] a sign-up's referral was not recorded", error);
  }
}

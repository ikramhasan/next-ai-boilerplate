import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import { creditGrant } from "@/db/schema/credit";
import {
  type ReferralStatus,
  referral,
  referralCode,
  referralDay,
  referralInvite,
} from "@/db/schema/referral";
import { waitlistEntry } from "@/db/schema/waitlist";
import { env } from "@/env";
import { readAppSettings } from "@/lib/admin/enforcement";
import { track } from "@/lib/analytics/server";
import { clientLimitKey, resolveClientIp } from "@/lib/auth/client-ip";
import { mailboxOf } from "@/lib/auth/mailbox";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { billingEnabled } from "@/lib/billing/config";
import {
  getCreditBalance,
  SIGNUP_ALREADY_CLAIMED_NOTE,
} from "@/lib/credits/balance";
import { mailboxHadAccount } from "@/lib/credits/mailbox-claim";
import { log } from "@/lib/log";
import { normalizeWaitlistEmail } from "@/lib/waitlist/email";
import {
  normalizeReferralCode,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  referralCodeOfCookies,
} from "./code";
import {
  REFERRAL_CLAIM_DAYS,
  REFERRAL_LIST_LIMIT,
  REFERRAL_LOOKUPS_PER_IP,
} from "./limits";
import { firstNameOf, maskEmail } from "./names";
import type { ReferralListItem } from "./types";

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
  return { id: row.id, firstName: firstNameOf(row.name) };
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
  // Without a per-client address there is no limit, like the sign-in ones:
  // one bucket for everyone would let anybody use it up.
  if (
    ip &&
    !(
      await consumeRateLimit(
        `referral-code:${clientLimitKey(ip)}`,
        REFERRAL_LOOKUPS_PER_IP,
      )
    ).allowed
  ) {
    return null;
  }
  return referrerOf(code);
}

/** Count an invite link opened, for the admin figures: a number a day. */
export async function countInviteOpened(): Promise<void> {
  await db
    .insert(referralDay)
    .values({ day: sql`(now() at time zone 'UTC')::date`, opened: 1 })
    .onConflictDoUpdate({
      target: referralDay.day,
      set: { opened: sql`${referralDay.opened} + 1` },
    });
}

/** The code remembered with a waitlist entry, for a sign-up weeks later. */
async function codeOfWaitlist(email: string): Promise<string | null> {
  const [row] = await db
    .select({ code: waitlistEntry.referralCode })
    .from(waitlistEntry)
    .where(eq(waitlistEntry.email, normalizeWaitlistEmail(email)));
  return row?.code ?? null;
}

/** The row itself, on today's terms; false when the account has one. */
async function insertReferral(
  referrerId: string,
  invitee: { id: string; email: string },
): Promise<boolean> {
  const { referralTerms } = await readAppSettings();
  const added = await db
    .insert(referral)
    .values({
      referrerId,
      inviteeId: invitee.id,
      referrerRewardMicros: referralTerms.referrerRewardMicros,
      inviteeRewardMicros: referralTerms.inviteeRewardMicros,
      holdDays: referralTerms.holdDays,
    })
    .onConflictDoNothing()
    .returning({ id: referral.id });
  return added.length > 0;
}

/**
 * The invited person confirmed their address: only now does the inviter
 * see them. Before that the row may be about someone who never signed up;
 * showing it would tell anyone who types an address into the sign-up form
 * whether it already had an account. Never throws.
 */
export async function confirmReferral(invitee: {
  id: string;
  email: string;
}): Promise<void> {
  try {
    const [row] = await db
      .update(referral)
      .set({ confirmedAt: sql`now()` })
      .where(
        and(eq(referral.inviteeId, invitee.id), isNull(referral.confirmedAt)),
      )
      .returning({ referrerId: referral.referrerId });
    if (row?.referrerId) {
      await db
        .update(referralInvite)
        .set({ joinedAt: sql`now()` })
        .where(
          and(
            eq(referralInvite.userId, row.referrerId),
            eq(referralInvite.mailbox, mailboxOf(invitee.email)),
          ),
        );
    }
  } catch (error) {
    log.error("[referrals] a confirmed referral was not shown", error);
  }
}

/**
 * Record who invited an account that was just created, by any method: the
 * code its browser carries, else the one it joined the waitlist with. Only
 * someone new counts: a mailbox that had an account before is not. Never
 * throws: a sign-up does not fail over it.
 */
export async function recordReferral(
  invitee: { id: string; email: string; emailVerified: boolean },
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
    if (await insertReferral(referrer.id, invitee)) {
      track(invitee.id, "referral_joined", { via: "sign_up" });
      // Google confirmed it already; an email sign-up does later.
      if (invitee.emailVerified) {
        await confirmReferral(invitee);
      }
    }
  } catch (error) {
    log.error("[referrals] a sign-up's referral was not recorded", error);
  }
}

/**
 * Whether the user may still enter someone's code: a new account, nobody's
 * yet, that never subscribed and never was an account before.
 */
export async function canClaimReferral(userId: string): Promise<boolean> {
  if (!(await referralsEnabled())) {
    return false;
  }
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.id, userId),
        gt(
          user.createdAt,
          sql`now() - make_interval(days => ${REFERRAL_CLAIM_DAYS})`,
        ),
        sql`not exists (select 1 from ${referral}
          where ${referral.inviteeId} = ${userId})`,
        sql`not exists (select 1 from ${billingSubscription}
          where ${billingSubscription.userId} = ${userId})`,
        // Its sign-up grant says so when the mailbox had credits before.
        sql`not exists (select 1 from ${creditGrant}
          where ${creditGrant.userId} = ${userId}
            and ${creditGrant.kind} = 'signup'
            and ${creditGrant.note} = ${SIGNUP_ALREADY_CLAIMED_NOTE})`,
      ),
    );
  return row !== undefined;
}

/** Enter a code after signing up; false when it is nobody's, or too late. */
export async function claimReferral(
  invitee: { id: string; email: string },
  code: string,
  headers: Headers,
): Promise<boolean> {
  const referrer = await lookUpReferrer(code, headers);
  // Issues the sign-up grant if nothing has yet: `canClaimReferral` reads
  // from it whether this mailbox had an account before.
  await getCreditBalance(invitee.id);
  if (
    !referrer ||
    referrer.id === invitee.id ||
    !(await canClaimReferral(invitee.id)) ||
    // Two people inviting each other: only the older account invites.
    !(await isOlder(referrer.id, invitee.id))
  ) {
    return false;
  }
  const added = await insertReferral(referrer.id, invitee);
  if (added) {
    track(invitee.id, "referral_joined", { via: "code" });
    await confirmReferral(invitee);
  }
  return added;
}

async function isOlder(userId: string, thanUserId: string): Promise<boolean> {
  const result = await db.execute<{ older: boolean }>(sql`
    select (select ${user.createdAt} from ${user} where ${user.id} = ${userId})
      < (select ${user.createdAt} from ${user} where ${user.id} = ${thanUserId})
      as older`);
  return result.rows[0]?.older === true;
}

/** What the invited person will get for subscribing; 0 when nothing. */
export async function pendingInviteeReward(userId: string): Promise<number> {
  const [row] = await db
    .select({ micros: referral.inviteeRewardMicros })
    .from(referral)
    .where(and(eq(referral.inviteeId, userId), eq(referral.status, "joined")));
  return row?.micros ?? 0;
}

const LIST_STATE: Record<ReferralStatus, ReferralListItem["state"]> = {
  joined: "joined",
  held: "pending",
  // The reason stays with the admins: a review may end either way.
  review: "pending",
  rewarded: "rewarded",
  void: "none",
};

/** Everyone the user invited by email, or who confirmed an account. */
export async function listReferrals(
  userId: string,
): Promise<ReferralListItem[]> {
  const [joined, invited] = await Promise.all([
    db
      .select({
        id: referral.id,
        status: referral.status,
        micros: referral.referrerRewardMicros,
        dueAt: referral.dueAt,
        createdAt: referral.createdAt,
        name: user.name,
        email: user.email,
      })
      .from(referral)
      .leftJoin(user, eq(user.id, referral.inviteeId))
      .where(
        and(eq(referral.referrerId, userId), isNotNull(referral.confirmedAt)),
      )
      .orderBy(desc(referral.createdAt))
      .limit(REFERRAL_LIST_LIMIT),
    db
      .select({
        id: referralInvite.id,
        email: referralInvite.email,
        createdAt: referralInvite.createdAt,
      })
      .from(referralInvite)
      .where(
        and(eq(referralInvite.userId, userId), isNull(referralInvite.joinedAt)),
      )
      .orderBy(desc(referralInvite.createdAt))
      .limit(REFERRAL_LIST_LIMIT),
  ]);
  return [
    ...joined.map((row) => ({
      id: row.id,
      name: row.name === null ? null : firstNameOf(row.name),
      email: row.email === null ? null : maskEmail(row.email),
      state: LIST_STATE[row.status],
      creditMicros: row.micros,
      dueAt: row.status === "held" ? (row.dueAt?.toISOString() ?? null) : null,
      at: row.createdAt.toISOString(),
    })),
    ...invited.map((row) => ({
      id: row.id,
      name: null,
      email: row.email,
      state: "invited" as const,
      creditMicros: 0,
      dueAt: null,
      at: row.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, REFERRAL_LIST_LIMIT);
}

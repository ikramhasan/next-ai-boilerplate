import "server-only";
import { and, eq, gt, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import {
  type ReferralFlag,
  type ReferralRow,
  referral,
} from "@/db/schema/referral";
import { readAppSettings } from "@/lib/admin/enforcement";
import { referralsUrl } from "@/lib/auth/links";
import { emailLocale } from "@/lib/auth/notices";
import { syncSubscription } from "@/lib/billing/sync";
import { queueEmail } from "@/lib/email/send";
import { referralRewardTemplate } from "@/lib/email/templates";
import { log } from "@/lib/log";
import { firstNameOf } from "./names";
import {
  grantReferral,
  lockGoodAccount,
  lockReferral,
  type ReferralVoidReason,
  voidReferral,
} from "./rewards";

/*
 * Paying the inviter once the hold is over (AGENTS.md "Referrals"): the
 * scheduler's pass, and an admin's approval. Kept apart from `rewards.ts`,
 * which `billing/sync.ts` calls: this asks the provider again first, so a
 * refund whose webhook was lost is not paid for.
 */

const BATCH = 50;
/** After the provider could not be asked. */
const RETRY_MS = 60 * 60 * 1000;

/**
 * Why an admin has to look before this inviter is paid: what was seen when
 * the invited person subscribed, and the cap. The inviter's row is locked,
 * so two rewards at once cannot both be the last one under it.
 */
async function reasonsToAsk(
  tx: Pick<typeof db, "$count">,
  row: ReferralRow,
  referrerId: string,
  monthlyCap: number,
): Promise<ReferralFlag[]> {
  const paidLately = await tx.$count(
    referral,
    and(
      eq(referral.referrerId, referrerId),
      eq(referral.status, "rewarded"),
      gt(referral.rewardedAt, sql`now() - interval '30 days'`),
    ),
  );
  return paidLately >= monthlyCap ? [...row.flags, "cap"] : row.flags;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A referral that waits, with both accounts locked (the invited person
 * first, as everywhere) and why it cannot be paid if one is lost; null when
 * it no longer waits.
 */
async function lockWaiting(
  tx: Transaction,
  id: string,
): Promise<{ row: ReferralRow; lost: "suspended" | "deleted" | null } | null> {
  const [seen] = await tx
    .select({ inviteeId: referral.inviteeId })
    .from(referral)
    .where(eq(referral.id, id));
  const invitee = await lockGoodAccount(tx, seen?.inviteeId ?? null);
  const [row] = await tx
    .select()
    .from(referral)
    .where(eq(referral.id, id))
    .for("update");
  if (!(row && (row.status === "held" || row.status === "review"))) {
    return null;
  }
  const referrer = await lockGoodAccount(tx, row.referrerId);
  const lost = [invitee, referrer].find((state) => state !== "good");
  return { row, lost: lost ?? null };
}

type Paid = { referrerId: string; inviteeId: string; micros: number };

/**
 * Settle one referral that waits: pay the inviter, or void it, or leave it
 * for an admin. `approved`: an admin decided, so neither the hold, the
 * flags nor the cap stop it (a returned payment and a lost account do).
 */
async function settleOne(
  id: string,
  approved: boolean,
): Promise<"rewarded" | "review" | "void" | "gone"> {
  const { referralTerms } = await readAppSettings();
  let paid: Paid | null = null;
  const outcome = await db.transaction(async (tx) => {
    const waiting = await lockWaiting(tx, id);
    if (!waiting) {
      return "gone";
    }
    const { row, lost } = waiting;
    if (lost || !(row.referrerId && row.inviteeId)) {
      await voidReferral(tx, row, lost ?? "deleted");
      return "void";
    }
    const flags = approved
      ? []
      : await reasonsToAsk(tx, row, row.referrerId, referralTerms.monthlyCap);
    if (flags.length > 0) {
      await tx
        .update(referral)
        .set({ status: "review", dueAt: null, flags })
        .where(eq(referral.id, id));
      return "review";
    }
    await grantReferral(tx, row.referrerId, id, row.referrerRewardMicros);
    await tx
      .update(referral)
      .set({ status: "rewarded", rewardedAt: sql`now()`, dueAt: null })
      .where(eq(referral.id, id));
    paid = {
      referrerId: row.referrerId,
      inviteeId: row.inviteeId,
      micros: row.referrerRewardMicros,
    };
    return "rewarded";
  });
  if (paid) {
    await tellInviter(paid);
  }
  return outcome;
}

async function tellInviter({ referrerId, inviteeId, micros }: Paid) {
  if (micros <= 0) {
    return;
  }
  const people = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
    })
    .from(user)
    .where(sql`${user.id} in (${referrerId}, ${inviteeId})`);
  const inviter = people.find((person) => person.id === referrerId);
  const invitee = people.find((person) => person.id === inviteeId);
  if (inviter && invitee) {
    queueEmail(
      inviter.email,
      referralRewardTemplate({
        locale: emailLocale(inviter),
        name: inviter.name,
        inviteeName: firstNameOf(invitee.name),
        creditMicros: micros,
        url: referralsUrl(),
      }),
    );
  }
}

/** Ask the provider about the payment behind a referral, writing its answer. */
async function refreshPayment(id: string): Promise<void> {
  const [row] = await db
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(referral)
    .innerJoin(
      billingSubscription,
      eq(billingSubscription.id, referral.subscriptionId),
    )
    .where(eq(referral.id, id));
  if (row) {
    await syncSubscription(row.subscriptionId);
  }
}

/** The scheduler's pass: every hold that is over, oldest first. */
export async function settleDueReferrals(): Promise<number> {
  const due = await db
    .select({ id: referral.id })
    .from(referral)
    .where(and(eq(referral.status, "held"), lte(referral.dueAt, sql`now()`)))
    .orderBy(referral.dueAt)
    .limit(BATCH);
  for (const { id } of due) {
    try {
      await refreshPayment(id);
      await settleOne(id, false);
    } catch (error) {
      log.error(
        "[referrals] a reward could not be settled; trying later",
        error,
      );
      await db
        .update(referral)
        .set({ dueAt: new Date(Date.now() + RETRY_MS) })
        .where(and(eq(referral.id, id), ne(referral.status, "void")));
    }
  }
  return due.length;
}

/** End the referral an account came through, whatever its state. */
export async function voidReferralOf(
  inviteeId: string,
  reason: ReferralVoidReason,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockGoodAccount(tx, inviteeId);
    const row = await lockReferral(tx, inviteeId);
    if (row && row.status !== "joined" && row.status !== "void") {
      await voidReferral(tx, row, reason);
    }
  });
}

/** An admin said yes (`src/lib/admin/referrals.ts`): pay it now. */
export async function payApprovedReferral(id: string) {
  await refreshPayment(id);
  return settleOne(id, true);
}

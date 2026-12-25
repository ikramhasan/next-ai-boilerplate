import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingAllowance, billingSubscription } from "@/db/schema/billing";
import { charge } from "@/db/schema/chat";
import { creditGrant, signupCreditClaim } from "@/db/schema/credit";
import { env } from "@/env";
import { readAppSettings } from "@/lib/admin/enforcement";
import { settleUserAllowances } from "@/lib/billing/allowance";
import { billingEnabled, billingSource } from "@/lib/billing/config";
import { signupClaimHashes } from "./signup-claim";

/*
 * A user's credits, recomputed from the ledger on every read (no balance
 * row, no cache): granted = sum of `credit_grant`, used = sum of
 * `credit_micros` over everything billed (the `charge` view: model calls and
 * tool requests). Every amount is integer micro-credits.
 *
 * Returns credits only: nothing here may return dollars, prices or token
 * counts (users see credits, never what the provider charged).
 *
 * A paid plan's credits are granted a month at a time and what is left of
 * a month is taken back when it ends (`src/lib/billing/allowance.ts`).
 * Those are ledger rows like any other, so the sum needs no special case;
 * a read that finds a month due settles it first, so the balance a user
 * is checked against is never a stale one.
 */

export interface CreditBalance {
  /**
   * What the meter measures against. For a subscriber, the credits they
   * had when the month in force began; otherwise everything ever granted.
   */
  grantedMicros: number;
  /** Used since that month began; otherwise ever. */
  usedMicros: number;
  /** `grantedMicros - usedMicros`; negative after an overdraft. */
  remainingMicros: number;
}

interface LedgerSums {
  granted: number;
  used: number;
  hasSignupGrant: boolean;
  /** A month of a plan ended or began and is not in the ledger yet. */
  allowanceDue: boolean;
  /** Total used when the month in force began; null without one. */
  monthStartUsed: number | null;
}

async function ledgerSums(
  userId: string,
  executor: Pick<typeof db, "execute"> = db,
): Promise<LedgerSums> {
  // Without billing there are no months to look for.
  const source = billingEnabled() ? billingSource() : null;
  const result = await executor.execute<{
    granted: string;
    used: string;
    signup: boolean;
    due: boolean;
    month_start_used: string | null;
  }>(sql`
    select
      (select coalesce(sum(${creditGrant.amountMicros}), 0)
        from ${creditGrant} where ${creditGrant.userId} = ${userId}) as granted,
      (select coalesce(sum(${charge.creditMicros}), 0)
        from ${charge} where ${charge.userId} = ${userId}) as used,
      exists (select 1 from ${creditGrant}
        where ${creditGrant.userId} = ${userId}
          and ${creditGrant.kind} = 'signup') as signup,
      exists (select 1 from ${billingSubscription}
        where ${billingSubscription.userId} = ${userId}
          and ${billingSubscription.source} = ${source}
          and ${billingSubscription.allowanceDueAt} <= now()) as due,
      (select ${billingAllowance.usedBeforeMicros}
        from ${billingAllowance}
        join ${billingSubscription}
          on ${billingSubscription.id} = ${billingAllowance.subscriptionId}
        where ${billingAllowance.userId} = ${userId}
          and ${billingSubscription.source} = ${source}
          and ${billingAllowance.settledAt} is null
        order by ${billingAllowance.periodStart} desc
        limit 1) as month_start_used
  `);
  const row = result.rows[0];
  return {
    granted: Number(row?.granted ?? 0),
    used: Number(row?.used ?? 0),
    hasSignupGrant: row?.signup === true,
    allowanceDue: row?.due === true,
    monthStartUsed:
      row?.month_start_used == null ? null : Number(row.month_start_used),
  };
}

/** Everything ever granted and used: what the ledger says. */
function lifetimeBalance({ granted, used }: LedgerSums): CreditBalance {
  return {
    grantedMicros: granted,
    usedMicros: used,
    remainingMicros: granted - used,
  };
}

/**
 * The same balance, measured from the start of a subscriber's month in
 * force: "320 of 2,000 used" this month, not a share of every credit the
 * account ever had. What remains is the same number either way.
 */
function meterBalance(sums: LedgerSums): CreditBalance {
  if (sums.monthStartUsed === null) {
    return lifetimeBalance(sums);
  }
  const remainingMicros = sums.granted - sums.used;
  const usedMicros = Math.max(sums.used - sums.monthStartUsed, 0);
  return {
    grantedMicros: remainingMicros + usedMicros,
    usedMicros,
    remainingMicros,
  };
}

/** Shown to admins on a sign-up grant of nothing (the email had them). */
export const SIGNUP_ALREADY_CLAIMED_NOTE =
  "No sign-up credits: they were already claimed for this email address (an earlier or deleted account, or the same address with a +tag).";

/**
 * Issue the user's one `signup` grant unless they have one, in one
 * transaction with the claim of their email (`signup_credit_claim`, which
 * outlives the account): the first account of a mailbox gets the configured
 * amount, any later one (re-created after deletion, a `+tag` variant) a
 * grant of 0 with a note saying why. The user row is locked, so concurrent
 * reads of one account issue one grant; two accounts of one mailbox race on
 * the claim's primary key, and the loser waits for the winner's commit and
 * gets 0.
 */
async function issueSignupGrant(userId: string): Promise<void> {
  const { signupCreditMicros } = await readAppSettings();
  await db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");
    if (!owner) {
      return;
    }
    const [existing] = await tx
      .select({ id: creditGrant.id })
      .from(creditGrant)
      .where(
        and(eq(creditGrant.userId, userId), eq(creditGrant.kind, "signup")),
      )
      .limit(1);
    if (existing) {
      return;
    }
    // The auth secret keys the hash (read here, never at module load).
    const hashes = signupClaimHashes(owner.email, env.BETTER_AUTH_SECRET);
    const claimed = await tx
      .insert(signupCreditClaim)
      .values(hashes.map((emailHash) => ({ emailHash })))
      .onConflictDoNothing()
      .returning({ emailHash: signupCreditClaim.emailHash });
    const first = claimed.length === hashes.length;
    await tx
      .insert(creditGrant)
      .values({
        userId,
        kind: "signup",
        amountMicros: first ? signupCreditMicros : 0,
        note: first ? null : SIGNUP_ALREADY_CLAIMED_NOTE,
      })
      .onConflictDoNothing({
        target: creditGrant.userId,
        where: sql`${creditGrant.kind} = 'signup'`,
      });
  });
}

/**
 * The user's credits, issuing their sign-up grant first if they have none
 * yet. This is how every account (new or old, any sign-up method) gets it:
 * on its first balance read, which a signed-in user's first turn makes.
 * A subscriber's month that ended or began is settled first, too, so the
 * balance a turn is refused or allowed on is the true one.
 */
export async function getCreditBalance(userId: string): Promise<CreditBalance> {
  const sums = await ledgerSums(userId);
  if (sums.hasSignupGrant && !sums.allowanceDue) {
    return meterBalance(sums);
  }
  if (!sums.hasSignupGrant) {
    await issueSignupGrant(userId);
  }
  if (sums.allowanceDue) {
    await settleUserAllowances(userId);
  }
  return meterBalance(await ledgerSums(userId));
}

/**
 * The user's credits as recorded, never issuing anything (for admin
 * screens: looking at an account must not change it). A user who has not
 * had a balance read yet shows no sign-up grant. `executor`: read inside a
 * transaction (one that holds a lock and is about to add a charge).
 */
export async function readCreditBalance(
  userId: string,
  executor?: Pick<typeof db, "execute">,
): Promise<CreditBalance> {
  return lifetimeBalance(await ledgerSums(userId, executor));
}

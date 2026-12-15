import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { charge } from "@/db/schema/chat";
import { creditGrant, signupCreditClaim } from "@/db/schema/credit";
import { env } from "@/env";
import { readAppSettings } from "@/lib/admin/enforcement";
import { signupClaimHash } from "./signup-claim";

/*
 * A user's credits, recomputed from the ledger on every read (no balance
 * row, no cache): granted = sum of `credit_grant`, used = sum of
 * `credit_micros` over everything billed (the `charge` view: model calls and
 * tool requests). Every amount is integer micro-credits.
 *
 * Returns credits only: nothing here may return dollars, prices or token
 * counts (users see credits, never what the provider charged).
 */

export interface CreditBalance {
  grantedMicros: number;
  usedMicros: number;
  /** `grantedMicros - usedMicros`; negative after an overdraft. */
  remainingMicros: number;
}

interface LedgerSums {
  granted: number;
  used: number;
  hasSignupGrant: boolean;
}

async function ledgerSums(userId: string): Promise<LedgerSums> {
  const result = await db.execute<{
    granted: string;
    used: string;
    signup: boolean;
  }>(sql`
    select
      (select coalesce(sum(${creditGrant.amountMicros}), 0)
        from ${creditGrant} where ${creditGrant.userId} = ${userId}) as granted,
      (select coalesce(sum(${charge.creditMicros}), 0)
        from ${charge} where ${charge.userId} = ${userId}) as used,
      exists (select 1 from ${creditGrant}
        where ${creditGrant.userId} = ${userId}
          and ${creditGrant.kind} = 'signup') as signup
  `);
  const row = result.rows[0];
  return {
    granted: Number(row?.granted ?? 0),
    used: Number(row?.used ?? 0),
    hasSignupGrant: row?.signup === true,
  };
}

function toBalance({ granted, used }: LedgerSums): CreditBalance {
  return {
    grantedMicros: granted,
    usedMicros: used,
    remainingMicros: granted - used,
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
    const claimed = await tx
      .insert(signupCreditClaim)
      // The auth secret keys the hash (read here, never at module load).
      .values({
        emailHash: signupClaimHash(owner.email, env.BETTER_AUTH_SECRET),
      })
      .onConflictDoNothing()
      .returning({ emailHash: signupCreditClaim.emailHash });
    const first = claimed.length > 0;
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
 */
export async function getCreditBalance(userId: string): Promise<CreditBalance> {
  const sums = await ledgerSums(userId);
  if (sums.hasSignupGrant) {
    return toBalance(sums);
  }
  await issueSignupGrant(userId);
  return toBalance(await ledgerSums(userId));
}

/**
 * The user's credits as recorded, never issuing anything (for admin
 * screens: looking at an account must not change it). A user who has not
 * had a balance read yet shows no sign-up grant.
 */
export async function readCreditBalance(
  userId: string,
): Promise<CreditBalance> {
  return toBalance(await ledgerSums(userId));
}

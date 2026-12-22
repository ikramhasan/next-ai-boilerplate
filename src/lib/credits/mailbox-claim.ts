import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { creditGrant, signupCreditClaim } from "@/db/schema/credit";
import { env } from "@/env";
import { signupClaimHashes } from "./signup-claim";

/*
 * Which mailboxes have had an account, as far as credits go: the claims
 * `issueSignupGrant` writes (`balance.ts`), which outlive the account.
 */

type Writer = Pick<typeof db, "select" | "insert">;

/** Whether an account with this mailbox had its sign-up credits before. */
export async function mailboxHadAccount(email: string): Promise<boolean> {
  const [row] = await db
    .select({ emailHash: signupCreditClaim.emailHash })
    .from(signupCreditClaim)
    .where(
      inArray(
        signupCreditClaim.emailHash,
        signupClaimHashes(email, env.BETTER_AUTH_SECRET),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * An account that had its sign-up credits moved to this address: claim it
 * too, or deleting the account and signing up with it again would count as
 * someone new. (An account without them yet claims it with its grant.)
 */
export async function claimMovedMailbox(
  tx: Writer,
  userId: string,
  email: string,
): Promise<void> {
  const [granted] = await tx
    .select({ id: creditGrant.id })
    .from(creditGrant)
    .where(and(eq(creditGrant.userId, userId), eq(creditGrant.kind, "signup")))
    .limit(1);
  if (granted) {
    await tx
      .insert(signupCreditClaim)
      .values(
        signupClaimHashes(email, env.BETTER_AUTH_SECRET).map((emailHash) => ({
          emailHash,
        })),
      )
      .onConflictDoNothing();
  }
}

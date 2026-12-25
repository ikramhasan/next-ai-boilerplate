import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { BillingSubscriptionRow } from "@/db/schema/billing";
import { planCancellation } from "@/db/schema/plan-cancellation";
import { track } from "@/lib/analytics/server";
import { log } from "@/lib/log";
import type { CancelAnswer } from "./cancel-answer";

/*
 * Why people cancel (`plan_cancellation`; AGENTS.md "Billing"). Saved after
 * the provider took the cancellation, and beside it: nothing here can fail
 * or delay one. The text is the user's own words, so it goes to the table
 * and nowhere else: not to analytics, and not to the log inside an error.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The database's error code, the one part of its error without values. */
function codeOf(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : null;
  const code = cause && typeof cause === "object" && "code" in cause;
  return code ? String(cause.code) : "unknown";
}

/**
 * Keep the answer to the cancellation in force; a second one replaces it.
 * No answer writes nothing. Never throws.
 */
export async function saveCancelAnswer(
  subscription: Pick<
    BillingSubscriptionRow,
    "id" | "userId" | "plan" | "interval"
  >,
  answer: CancelAnswer,
): Promise<void> {
  const { reasons, comment } = answer;
  if (reasons.length === 0 && comment === null) {
    return;
  }
  const { id, userId, plan, interval } = subscription;
  let first: boolean;
  try {
    const [saved] = await db
      .insert(planCancellation)
      .values({ userId, subscriptionId: id, plan, interval, reasons, comment })
      .onConflictDoUpdate({
        target: planCancellation.subscriptionId,
        targetWhere: sql`${planCancellation.resumedAt} is null`,
        set: { plan, interval, reasons, comment, updatedAt: new Date() },
      })
      // Postgres's own mark of a row just inserted, not updated.
      .returning({ inserted: sql<boolean>`xmax = 0` });
    first = saved?.inserted === true;
  } catch (error) {
    // Not the error itself: a failed query's message lists its values.
    log.error(
      `[billing] a cancellation's answer was not saved (${codeOf(error)})`,
    );
    return;
  }
  if (first) {
    track(userId, "cancel_reason_given", {
      product: plan,
      interval,
      reasons,
      commented: comment !== null,
    });
  }
}

const renews = (status: string) => status === "active" || status === "trialing";

/**
 * The subscription as it was and as it is now written: when that takes back
 * a cancellation, whoever did it (the user here, or at the provider), its
 * answer is marked, so a later cancellation gets one of its own.
 */
export async function markCancellationResumed(
  tx: Transaction,
  before: Pick<BillingSubscriptionRow, "status"> | undefined,
  after: Pick<BillingSubscriptionRow, "id" | "status">,
): Promise<void> {
  if (!before || renews(before.status) || !renews(after.status)) {
    return;
  }
  await tx
    .update(planCancellation)
    .set({ resumedAt: sql`now()` })
    .where(
      and(
        eq(planCancellation.subscriptionId, after.id),
        isNull(planCancellation.resumedAt),
      ),
    );
}

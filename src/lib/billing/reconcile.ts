import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { billingSubscription } from "@/db/schema/billing";
import { databaseNow } from "./allowance";
import { getBackend } from "./backend";
import { billingSource } from "./config";
import {
  OVERDUE_BATCH_SIZE,
  OVERDUE_SYNC_EVERY_MS,
  PENDING_CHANGE_LEAD_MS,
  PENDING_CHANGE_SAFETY_MS,
  SWEEP_MAX_PAGES,
  SWEEP_MAX_SINGLE_FETCHES,
} from "./limits";
import { productIdFor } from "./products";
import { pendingChangeDue, type SubscriptionSnapshot } from "./state";
import { applySnapshot, syncSubscription } from "./sync";
import { LIVE_STATUSES } from "./types";

/*
 * The work nobody triggers: a daily comparison of every subscription with
 * the provider (so a webhook that never came is corrected within a day,
 * whatever happened to it), a closer watch on the ones whose paid period
 * just ended (so a lost renewal is corrected within minutes), changes that
 * wait for a period's end, and subscriptions of accounts that were banned
 * for good.
 */

const interval = (ms: number) => sql`make_interval(secs => ${ms / 1000})`;

export interface SweepSummary {
  seen: number;
  /** Rows whose stored state changed or that were new to us. */
  written: number;
  ignored: number;
  /** Items the provider listed that could not be read. */
  unreadable: number;
  /** Live rows the provider did not list, fetched one by one. */
  refetched: number;
  /** Live rows the provider no longer knows. */
  missing: string[];
  failed: number;
}

/** Write one listed subscription, through the same path as a webhook. */
async function writeListed(
  snapshot: SubscriptionSnapshot,
  fetchedAt: Date,
  summary: SweepSummary,
): Promise<void> {
  summary.seen += 1;
  try {
    const applied = await applySnapshot(snapshot, fetchedAt);
    // Newer state arrived meanwhile, or a second live subscription: both
    // are settled by the full path, from a fresh fetch.
    const result =
      applied.outcome === "stale" || applied.outcome === "duplicate"
        ? await syncSubscription(snapshot.id)
        : applied;
    if (result.outcome === "ignored") {
      summary.ignored += 1;
    } else {
      summary.written += 1;
    }
  } catch (error) {
    summary.failed += 1;
    log.error(
      `[billing] the sweep could not write subscription ${snapshot.id}`,
      error,
    );
  }
}

/** Every page of the provider's subscriptions, each item written. */
async function writeEveryListed(summary: SweepSummary): Promise<void> {
  const backend = getBackend();
  let page: number | null = 1;
  for (let pages = 1; page !== null; pages += 1) {
    if (pages > SWEEP_MAX_PAGES) {
      log.error(
        `[billing] the sweep stopped after ${SWEEP_MAX_PAGES} pages: later subscriptions were not compared`,
      );
      return;
    }
    const fetchedAt = await databaseNow(db);
    const listed = await backend.listSubscriptions(page);
    summary.unreadable += listed.skipped;
    for (const snapshot of listed.items) {
      await writeListed(snapshot, fetchedAt, summary);
    }
    page = listed.nextPage;
  }
}

/** The live rows the listing did not touch, fetched one by one. */
async function refetchUnseen(
  since: Date,
  summary: SweepSummary,
): Promise<void> {
  const unseen = await db
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        inArray(billingSubscription.status, [...LIVE_STATUSES]),
        lt(billingSubscription.syncedAt, since),
      ),
    )
    .limit(SWEEP_MAX_SINGLE_FETCHES);
  for (const { subscriptionId } of unseen) {
    summary.refetched += 1;
    try {
      const result = await syncSubscription(subscriptionId);
      if (result.outcome === "missing") {
        // Its credits still end with its paid period; only say so.
        summary.missing.push(subscriptionId);
      }
    } catch (error) {
      summary.failed += 1;
      log.error(
        `[billing] the sweep could not fetch subscription ${subscriptionId}`,
        error,
      );
    }
  }
}

/**
 * Read every subscription from the provider and write what it says,
 * through the same path as a webhook. Then fetch the live rows the
 * listing did not mention, one by one.
 */
export async function sweepSubscriptions(): Promise<SweepSummary> {
  const summary: SweepSummary = {
    seen: 0,
    written: 0,
    ignored: 0,
    unreadable: 0,
    refetched: 0,
    missing: [],
    failed: 0,
  };
  const startedAt = await databaseNow(db);
  await writeEveryListed(summary);
  await refetchUnseen(startedAt, summary);
  if (summary.missing.length > 0) {
    log.error(
      `[billing] the provider no longer knows ${summary.missing.length} subscription(s) we hold as live: ${summary.missing.join(", ")}`,
    );
  }
  return summary;
}

/**
 * Ask the provider about subscriptions whose paid period has ended while
 * we still hold them as live: a renewal, a failed payment or the end of a
 * cancelled plan is due, and its webhook may never come. Each is asked
 * about every `OVERDUE_SYNC_EVERY_MS` until the provider's answer moves it
 * on, so a subscriber whose renewal webhook was lost has their new month
 * within minutes, not at the next daily sweep.
 */
export async function syncOverdueSubscriptions(): Promise<number> {
  const overdue = await db
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        inArray(billingSubscription.status, [...LIVE_STATUSES]),
        lte(billingSubscription.currentPeriodEnd, sql`now()`),
        sql`${billingSubscription.syncedAt} < now() - ${interval(OVERDUE_SYNC_EVERY_MS)}`,
      ),
    )
    .orderBy(asc(billingSubscription.syncedAt))
    .limit(OVERDUE_BATCH_SIZE);
  for (const { subscriptionId } of overdue) {
    try {
      const result = await syncSubscription(subscriptionId);
      if (result.outcome !== "synced") {
        // Not written (the provider forgot it, or it is not readable):
        // do not ask again every minute.
        await db
          .update(billingSubscription)
          .set({ syncedAt: sql`now()` })
          .where(eq(billingSubscription.subscriptionId, subscriptionId));
      }
    } catch (error) {
      log.error(
        `[billing] the overdue subscription ${subscriptionId} could not be fetched (tried again next minute)`,
        error,
      );
    }
  }
  return overdue.length;
}

/**
 * Send the changes that were waiting for their period's end and whose
 * time has come. Each one is checked against a fresh snapshot first: the
 * period must not have renewed meanwhile, or the provider would start a
 * new period and charge again. A change that misses its window (the
 * server was down for the last hour of the period) stays on the row and
 * goes out before the next renewal.
 */
export async function applyDuePendingChanges(): Promise<number> {
  const due = await db
    .select({
      id: billingSubscription.id,
      subscriptionId: billingSubscription.subscriptionId,
    })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.status, "active"),
        isNotNull(billingSubscription.pendingPlan),
        sql`${billingSubscription.currentPeriodEnd} - now() <= ${interval(PENDING_CHANGE_LEAD_MS)}`,
        sql`${billingSubscription.currentPeriodEnd} - now() > ${interval(PENDING_CHANGE_SAFETY_MS)}`,
      ),
    );
  let applied = 0;
  for (const { id, subscriptionId } of due) {
    try {
      await syncSubscription(subscriptionId);
      const [row] = await db
        .select()
        .from(billingSubscription)
        .where(eq(billingSubscription.id, id));
      const stillDue =
        row?.status === "active" &&
        row.pendingPlan !== null &&
        row.pendingInterval !== null &&
        pendingChangeDue({
          periodEnd: row.currentPeriodEnd,
          now: await databaseNow(db),
          leadMs: PENDING_CHANGE_LEAD_MS,
          safetyMs: PENDING_CHANGE_SAFETY_MS,
        });
      if (!(stillDue && row.pendingPlan && row.pendingInterval)) {
        continue;
      }
      const productId = await productIdFor({
        plan: row.pendingPlan,
        interval: row.pendingInterval,
      });
      await getBackend().changeProduct(subscriptionId, productId, "none");
      // Writes the new plan; the waiting change is cleared with it.
      await syncSubscription(subscriptionId);
      applied += 1;
    } catch (error) {
      log.error(
        `[billing] the waiting plan change of ${subscriptionId} could not be sent (tried again next minute)`,
        error,
      );
    }
  }
  return applied;
}

/**
 * A banned account cannot use what it pays for. A subscription whose
 * owner is banned for good, or past the end of the paid period, is set to
 * end with that period: it is never charged again, and an admin who lifts
 * the ban in time leaves the user free to resume it.
 */
export async function endSubscriptionsOfBannedUsers(): Promise<number> {
  const rows = await db
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .innerJoin(userBan, eq(userBan.userId, billingSubscription.userId))
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.status, "active"),
        or(
          isNull(userBan.expiresAt),
          gt(userBan.expiresAt, billingSubscription.currentPeriodEnd),
        ),
      ),
    );
  let ended = 0;
  for (const { subscriptionId } of rows) {
    try {
      await getBackend().cancel(subscriptionId, "period-end");
      await syncSubscription(subscriptionId);
      ended += 1;
    } catch (error) {
      log.error(
        `[billing] the subscription ${subscriptionId} of a banned user could not be ended`,
        error,
      );
    }
  }
  return ended;
}

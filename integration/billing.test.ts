import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import {
  billingAllowance,
  billingEvent,
  billingSubscription,
} from "@/db/schema/billing";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  databaseNow,
  settleDueAllowances,
  settleUserAllowances,
} from "@/lib/billing/allowance";
import { webhookSecret } from "@/lib/billing/config";
import { BillingRefusal, BillingUpstreamError } from "@/lib/billing/errors";
import { processDueEvents, processEvent } from "@/lib/billing/events";
import {
  EVENT_MAX_ATTEMPTS,
  OVERDUE_SYNC_EVERY_MS,
  PENDING_CHANGE_LEAD_MS,
  RENEWAL_GRACE_MS,
} from "@/lib/billing/limits";
import {
  cancelPlan,
  changePlan,
  confirmCheckout,
  endSubscriptionForDeletedAccount,
  getSubscriptionView,
  keepCurrentPlan,
  portalUrl,
  resumePlan,
  startCheckout,
} from "@/lib/billing/manage";
import {
  mockCalls,
  mockFailNext,
  mockPutSubscription,
  mockRemoveSubscription,
  resetBillingMock,
} from "@/lib/billing/mock-backend";
import {
  payMockCheckout,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";
import { externalIdOf, type PlanChoice } from "@/lib/billing/plans";
import {
  applyDuePendingChanges,
  endSubscriptionsOfBannedUsers,
  sweepSubscriptions,
  syncOverdueSubscriptions,
} from "@/lib/billing/reconcile";
import { signWebhookBody } from "@/lib/billing/signature";
import { addMonths, type SubscriptionSnapshot } from "@/lib/billing/state";
import { applySnapshot, syncSubscription } from "@/lib/billing/sync";
import { acceptWebhook } from "@/lib/billing/webhook";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { getUserPlan } from "@/lib/credits/user-plan";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * Billing against the real database, with the mock provider (forced by
 * the integration config, so no test reaches Creem).
 *
 * The first half moves time by hand (`applySnapshot` and the settle pass
 * take the time they reason about): a month of credits is granted once,
 * what is left expires, a renewal leaves no gap, and no ordering, repeat
 * or delay of the same facts changes the ledger. The second half goes
 * through the real paths at the real time: webhooks, checkout, the user's
 * actions, the scheduler's passes.
 */

const C = MICRO_CREDITS_PER_CREDIT;
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Cancelling without saying why. */
const SILENT = { reasons: [], comment: null };

const PLUS: PlanChoice = { plan: "plus", interval: "month" };
const PRO: PlanChoice = { plan: "pro", interval: "month" };
const PLUS_YEARLY: PlanChoice = { plan: "plus", interval: "year" };
const PRO_YEARLY: PlanChoice = { plan: "pro", interval: "year" };

/** A period far from today: nothing here depends on the real date. */
const START = new Date("2031-03-10T08:00:00.000Z");
const END = addMonths(START, 1);
const later = (date: Date, ms: number) => new Date(date.getTime() + ms);

const userIds: string[] = [];

async function seedUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

/** Use `credits` of the user's balance, as a charged tool request does. */
async function spend(userId: string, credits: number) {
  await db.insert(toolCharge).values({
    userId,
    chargeKey: `test:${randomUUID()}`,
    toolName: "test",
    operation: "test",
    units: 1,
    pricePerThousandNanoUsd: 0,
    costNanoUsd: 0,
    creditMarkupBps: 0,
    creditMicros: credits * C,
  });
}

/** Credits that do not expire, as an admin's grant. */
async function give(userId: string, credits: number) {
  await db
    .insert(creditGrant)
    .values({ userId, kind: "admin", amountMicros: credits * C, note: "test" });
}

/** The user's ledger in order, in whole credits. */
async function ledger(userId: string): Promise<[string, number][]> {
  const rows = await db
    .select({ kind: creditGrant.kind, amount: creditGrant.amountMicros })
    .from(creditGrant)
    .where(eq(creditGrant.userId, userId))
    .orderBy(asc(creditGrant.id));
  return rows.map((row) => [row.kind, row.amount / C]);
}

async function remaining(userId: string): Promise<number> {
  return (await readCreditBalance(userId)).remainingMicros / C;
}

let sequence = 0;

function snapshot(
  userId: string,
  overrides: Partial<SubscriptionSnapshot> & { choice?: PlanChoice } = {},
): SubscriptionSnapshot {
  const { choice = PLUS, ...rest } = overrides;
  sequence += 1;
  const periodStart = rest.currentPeriodStart ?? START;
  return {
    id: `sub_test_${process.pid}_${sequence}`,
    status: "active",
    productId: `mock_prod_${externalIdOf(choice)}`,
    externalId: externalIdOf(choice),
    customerId: `cust_test_${userId}`,
    userId,
    currentPeriodStart: periodStart,
    currentPeriodEnd: END,
    canceledAt: null,
    lastTransaction: { id: "tran_test", status: "paid", periodStart },
    ...rest,
  };
}

/** Write a snapshot as if fetched just now, reasoning about time `at`. */
async function apply(snap: SubscriptionSnapshot, at: Date) {
  return applySnapshot(snap, await databaseNow(db), at);
}

async function subscriptionRow(subscriptionId: string) {
  const [row] = await db
    .select()
    .from(billingSubscription)
    .where(eq(billingSubscription.subscriptionId, subscriptionId));
  return row;
}

async function months(userId: string) {
  return db
    .select()
    .from(billingAllowance)
    .where(eq(billingAllowance.userId, userId))
    .orderBy(asc(billingAllowance.periodStart));
}

beforeEach(() => {
  resetBillingMock();
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await db.execute(sql`delete from billing_event where source = 'mock'`);
  await closeDb();
});

describe("a paid month", () => {
  it("grants the plan's credits once, however often it is heard of", async () => {
    const userId = await seedUser("grant-once");
    const snap = snapshot(userId);
    expect(await apply(snap, later(START, MINUTE))).toMatchObject({
      outcome: "synced",
      userId,
    });
    await apply(snap, later(START, 2 * MINUTE));
    await apply(snap, later(START, 5 * DAY));
    await settleUserAllowances(userId, later(START, 6 * DAY));

    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
    const granted = await months(userId);
    expect(granted).toHaveLength(1);
    // The month's recurring revenue, frozen with it: Plus is $20 a month.
    expect(granted[0]).toMatchObject({
      mrrCents: 2000,
      interval: "month",
      upgradedAt: null,
    });
    expect(await remaining(userId)).toBe(2000);
    const row = await subscriptionRow(snap.id);
    expect(row).toMatchObject({ plan: "plus", interval: "month", userId });
    // The next time anything happens by itself: the month's end, plus the
    // wait for the renewal.
    expect(row?.allowanceDueAt).toEqual(later(END, RENEWAL_GRACE_MS));
  });

  it("takes back what is left when the month ends without a renewal", async () => {
    const userId = await seedUser("expire");
    await apply(snapshot(userId), START);
    await spend(userId, 500);

    // Still waiting for the renewal: nothing yet.
    await settleUserAllowances(userId, later(END, RENEWAL_GRACE_MS - MINUTE));
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);

    await settleUserAllowances(userId, later(END, RENEWAL_GRACE_MS));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1500],
    ]);
    expect(await remaining(userId)).toBe(0);
    // Closed for good: nothing more is due, and nothing more happens.
    await settleUserAllowances(userId, later(END, 40 * DAY));
    expect(await ledger(userId)).toHaveLength(2);
    const [month] = await months(userId);
    expect(month?.expiredMicros).toBe(1500 * C);
  });

  it("renews without a moment of no credits", async () => {
    const userId = await seedUser("renew");
    const first = snapshot(userId);
    await apply(first, START);
    await spend(userId, 500);

    // Ten seconds after the period ended, the renewal is heard of.
    const renewed = {
      ...first,
      currentPeriodStart: END,
      currentPeriodEnd: addMonths(END, 1),
      lastTransaction: { id: "tran_2", status: "paid", periodStart: END },
    };
    // Between the end and the renewal the old credits are still there.
    await settleUserAllowances(userId, later(END, 5000));
    expect(await remaining(userId)).toBe(1500);

    await apply(renewed, later(END, 10_000));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1500],
      ["subscription", 2000],
    ]);
    // Nothing rolled over: a full month, not 3,500.
    expect(await remaining(userId)).toBe(2000);
    expect(await months(userId)).toHaveLength(2);
  });

  it("ends at once when the subscription is cancelled now", async () => {
    const userId = await seedUser("cancel-now");
    const snap = snapshot(userId);
    await apply(snap, START);
    await spend(userId, 200);
    await apply(
      { ...snap, status: "canceled", canceledAt: later(START, DAY) },
      later(START, DAY),
    );
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1800],
    ]);
    expect((await subscriptionRow(snap.id))?.allowanceDueAt).toBeNull();
  });

  it("runs to the period's end when the cancellation is scheduled, and no longer", async () => {
    const userId = await seedUser("cancel-end");
    const snap = snapshot(userId);
    await apply(snap, START);
    await apply({ ...snap, status: "scheduled_cancel" }, later(START, DAY));
    // Paid until the end: the credits stay.
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
    expect((await subscriptionRow(snap.id))?.allowanceDueAt).toEqual(END);

    await settleUserAllowances(userId, later(END, -MINUTE));
    expect(await ledger(userId)).toHaveLength(1);
    // No renewal is coming, so there is nothing to wait for.
    await settleUserAllowances(userId, END);
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -2000],
    ]);
  });

  it("grants nothing for a period whose payment failed", async () => {
    const userId = await seedUser("past-due");
    const snap = snapshot(userId);
    await apply(snap, START);
    await spend(userId, 100);
    await apply({ ...snap, status: "past_due" }, later(END, 30_000));
    // Not waiting for a renewal any more: the month is closed.
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1900],
    ]);
    // The card is charged after all: a new period, a new month.
    const recovered = {
      ...snap,
      currentPeriodStart: END,
      currentPeriodEnd: addMonths(END, 1),
      lastTransaction: { id: "tran_2", status: "paid", periodStart: END },
    };
    await apply(recovered, later(END, 2 * DAY));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1900],
      ["subscription", 2000],
    ]);
  });

  it("keeps a paid month's credits when something fails inside it", async () => {
    const userId = await seedUser("past-due-mid");
    const snap = snapshot(userId);
    await apply(snap, START);
    await apply({ ...snap, status: "past_due" }, later(START, 10 * DAY));
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
    expect(await remaining(userId)).toBe(2000);
  });

  it("grants a period that had not begun by our clock when it was heard of", async () => {
    // The provider's clock runs a little ahead of ours, or a renewal is
    // announced early: the period starts in two seconds.
    const userId = await seedUser("early");
    const snap = snapshot(userId);
    await apply(snap, later(START, -2000));
    expect(await ledger(userId)).toEqual([]);
    // Not forgotten: due at the period's start.
    expect((await subscriptionRow(snap.id))?.allowanceDueAt).toEqual(START);
    await settleUserAllowances(userId, later(START, -1));
    expect(await ledger(userId)).toEqual([]);
    await settleUserAllowances(userId, START);
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
  });

  it("pays a debt first, and takes back only what is really left", async () => {
    const userId = await seedUser("debt");
    await spend(userId, 300);
    expect(await remaining(userId)).toBe(-300);
    await apply(snapshot(userId), START);
    expect(await remaining(userId)).toBe(1700);
    await spend(userId, 100);
    await settleUserAllowances(userId, later(END, RENEWAL_GRACE_MS));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1600],
    ]);
    expect(await remaining(userId)).toBe(0);
  });

  it("never expires credits that were not the plan's", async () => {
    const userId = await seedUser("permanent");
    await give(userId, 300);
    await apply(snapshot(userId), START);
    await spend(userId, 1200);
    await settleUserAllowances(userId, later(END, RENEWAL_GRACE_MS));
    // 800 of the month's 2,000 were left; the 300 are untouched.
    expect(await ledger(userId)).toEqual([
      ["admin", 300],
      ["subscription", 2000],
      ["subscription_expiry", -800],
    ]);
    expect(await remaining(userId)).toBe(300);
  });

  it("spends the month's credits before the ones that do not expire", async () => {
    const userId = await seedUser("order");
    await give(userId, 300);
    await apply(snapshot(userId), START);
    await spend(userId, 2100);
    await settleUserAllowances(userId, later(END, RENEWAL_GRACE_MS));
    expect(await ledger(userId)).toEqual([
      ["admin", 300],
      ["subscription", 2000],
    ]);
    expect(await remaining(userId)).toBe(200);
    expect((await months(userId))[0]?.expiredMicros).toBe(0);
  });
});

describe("a yearly subscription", () => {
  it("is granted month by month, twelve times and never a thirteenth", async () => {
    const userId = await seedUser("yearly");
    const yearEnd = addMonths(START, 12);
    const snap = snapshot(userId, {
      choice: PLUS_YEARLY,
      currentPeriodEnd: yearEnd,
    });
    await apply(snap, START);
    expect(await remaining(userId)).toBe(2000);
    expect((await subscriptionRow(snap.id))?.allowanceDueAt).toEqual(
      addMonths(START, 1),
    );

    for (let month = 1; month < 12; month += 1) {
      await spend(userId, 100 * month);
      const boundary = addMonths(START, month);
      // A second before the boundary nothing moves.
      await settleUserAllowances(userId, later(boundary, -1000));
      expect(await months(userId)).toHaveLength(month);
      await settleUserAllowances(userId, boundary);
      expect(await months(userId)).toHaveLength(month + 1);
      // Each month starts full, whatever the last one left.
      expect(await remaining(userId)).toBe(2000);
    }

    // The year ends; the last month waits for the renewal, then closes.
    await settleUserAllowances(userId, later(yearEnd, RENEWAL_GRACE_MS));
    await settleUserAllowances(userId, later(yearEnd, 90 * DAY));
    const rows = await months(userId);
    expect(rows).toHaveLength(12);
    expect(rows.every((row) => row.settledAt !== null)).toBe(true);
    // Each month is worth a twelfth of the yearly price ($200).
    expect(
      rows.every((row) => row.mrrCents === 1667 && row.interval === "year"),
    ).toBe(true);
    const entries = await ledger(userId);
    expect(entries.filter(([kind]) => kind === "subscription")).toHaveLength(
      12,
    );
    expect(await remaining(userId)).toBe(0);
    expect((await subscriptionRow(snap.id))?.allowanceDueAt).toBeNull();
  });

  it("grants a month it only hears of late, and only that one", async () => {
    const userId = await seedUser("yearly-late");
    const snap = snapshot(userId, {
      choice: PRO_YEARLY,
      currentPeriodEnd: addMonths(START, 12),
    });
    // First heard of in the fourth month (webhooks were down).
    await apply(snap, later(addMonths(START, 3), 2 * DAY));
    expect(await ledger(userId)).toEqual([["subscription", 10_000]]);
    const [month] = await months(userId);
    expect(month?.periodStart).toEqual(addMonths(START, 3));
    expect(month?.periodEnd).toEqual(addMonths(START, 4));
  });
});

describe("changing plan", () => {
  it("tops a month up for an upgrade, for the time left, once", async () => {
    const userId = await seedUser("upgrade");
    const snap = snapshot(userId, {
      currentPeriodStart: new Date("2031-06-01T00:00:00.000Z"),
      currentPeriodEnd: new Date("2031-07-01T00:00:00.000Z"),
    });
    await apply(snap, snap.currentPeriodStart);
    await spend(userId, 1900);

    // Half the month gone: half the difference between the plans.
    const half = new Date("2031-06-16T00:00:00.000Z");
    const upgraded = {
      ...snap,
      externalId: externalIdOf(PRO),
      productId: "mock_prod_pro-monthly",
    };
    await apply(upgraded, half);
    await apply(upgraded, later(half, MINUTE));
    await apply(upgraded, later(half, 5 * DAY));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_topup", 4000],
    ]);
    expect(await remaining(userId)).toBe(4100);
    expect((await subscriptionRow(snap.id))?.plan).toBe("pro");

    // What is left of both is taken back at the end.
    await settleUserAllowances(
      userId,
      later(snap.currentPeriodEnd, RENEWAL_GRACE_MS),
    );
    expect(await remaining(userId)).toBe(0);
    const [month] = await months(userId);
    expect(month).toMatchObject({
      plan: "pro",
      rateMicros: 10_000 * C,
      // Raised with the plan: Pro is $100 a month, from the upgrade on;
      // Plus's $20 before it (the first `apply` that saw it).
      mrrCents: 10_000,
      upgradedAt: half,
      upgradedFromPlan: "plus",
      upgradedFromMrrCents: 2000,
      grantedMicros: 6000 * C,
      expiredMicros: 4100 * C,
    });
  });

  it("neither adds nor takes for a lower plan; the next month is the new one", async () => {
    const userId = await seedUser("downgrade");
    const snap = snapshot(userId, { choice: PRO });
    await apply(snap, START);
    const lowered = {
      ...snap,
      externalId: externalIdOf(PLUS),
      productId: "mock_prod_plus-monthly",
    };
    // Sent just before the renewal, as the scheduler does.
    await apply(lowered, later(END, -30 * MINUTE));
    expect(await ledger(userId)).toEqual([["subscription", 10_000]]);

    await apply(
      {
        ...lowered,
        currentPeriodStart: END,
        currentPeriodEnd: addMonths(END, 1),
        lastTransaction: { id: "tran_2", status: "paid", periodStart: END },
      },
      later(END, 5000),
    );
    expect(await ledger(userId)).toEqual([
      ["subscription", 10_000],
      ["subscription_expiry", -10_000],
      ["subscription", 2000],
    ]);
  });

  it("does not hand out a second month to someone who restarts their period", async () => {
    // Monthly to yearly restarts the period at the provider and refunds
    // the unused time. Having used the whole month on day one, the new
    // period's first month must not be another full one.
    const userId = await seedUser("restart-heavy");
    const snap = snapshot(userId, { choice: PRO });
    await apply(snap, START);
    await spend(userId, 10_000);

    const restartAt = later(START, 3 * DAY);
    const yearly = {
      ...snap,
      externalId: externalIdOf(PRO_YEARLY),
      productId: "mock_prod_pro-yearly",
      currentPeriodStart: restartAt,
      currentPeriodEnd: addMonths(restartAt, 12),
      lastTransaction: { id: "tran_2", status: "paid", periodStart: restartAt },
    };
    await apply(yearly, later(restartAt, 1000));
    const entries = await ledger(userId);
    expect(entries[0]).toEqual(["subscription", 10_000]);
    expect(entries).toHaveLength(2);
    const [, firstOfYear] = entries[1] as [string, number];
    // 3 of 31 days had passed, so about a tenth of the month was earned.
    expect(firstOfYear).toBeGreaterThan(900);
    expect(firstOfYear).toBeLessThan(1000);
    // From the second month on, a full one.
    await settleUserAllowances(userId, addMonths(restartAt, 1));
    expect((await ledger(userId)).at(-1)).toEqual(["subscription", 10_000]);
    expect((await subscriptionRow(snap.id))?.carryMicros).toBe(0);
  });

  it("gives a light user their whole first month after a restart", async () => {
    const userId = await seedUser("restart-light");
    const snap = snapshot(userId, { choice: PRO });
    await apply(snap, START);
    await spend(userId, 200);

    const restartAt = later(START, 15 * DAY);
    await apply(
      {
        ...snap,
        externalId: externalIdOf(PRO_YEARLY),
        productId: "mock_prod_pro-yearly",
        currentPeriodStart: restartAt,
        currentPeriodEnd: addMonths(restartAt, 12),
        lastTransaction: {
          id: "tran_2",
          status: "paid",
          periodStart: restartAt,
        },
      },
      later(restartAt, 1000),
    );
    expect(await ledger(userId)).toEqual([
      ["subscription", 10_000],
      ["subscription_expiry", -9800],
      ["subscription", 10_000],
    ]);
    expect(await remaining(userId)).toBe(10_000);
  });
});

describe("a refund", () => {
  it("of the period in force takes back its unused credits and grants no more in it", async () => {
    const userId = await seedUser("refund");
    const yearEnd = addMonths(START, 12);
    const snap = snapshot(userId, {
      choice: PLUS_YEARLY,
      currentPeriodEnd: yearEnd,
    });
    await apply(snap, START);
    await spend(userId, 400);
    const refunded = {
      ...snap,
      lastTransaction: {
        id: "tran_test",
        status: "refunded",
        periodStart: START,
      },
    };
    await apply(refunded, later(START, 2 * DAY));
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1600],
    ]);
    // The year goes on at the provider; no month of it is granted again.
    await apply(refunded, later(addMonths(START, 2), DAY));
    await settleUserAllowances(userId, later(addMonths(START, 5), DAY));
    expect(await ledger(userId)).toHaveLength(2);
    // Even if a later payment hides the refunded one in the snapshot.
    await apply(snap, later(addMonths(START, 6), DAY));
    expect(await ledger(userId)).toHaveLength(2);

    // The next period is paid for again: credits again.
    await apply(
      {
        ...snap,
        currentPeriodStart: yearEnd,
        currentPeriodEnd: addMonths(yearEnd, 12),
        lastTransaction: { id: "tran_2", status: "paid", periodStart: yearEnd },
      },
      later(yearEnd, MINUTE),
    );
    expect((await ledger(userId)).at(-1)).toEqual(["subscription", 2000]);
  });

  it("of an earlier period (the provider's own, on a restart) changes nothing", async () => {
    const userId = await seedUser("refund-old");
    const snap = snapshot(userId);
    await apply(snap, START);
    await apply(
      {
        ...snap,
        lastTransaction: {
          id: "tran_old",
          status: "refunded",
          periodStart: later(START, -31 * DAY),
        },
      },
      later(START, DAY),
    );
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
    expect((await subscriptionRow(snap.id))?.refundedPeriodStart).toBeNull();
  });
});

describe("whose subscription it is", () => {
  it("ignores a product that is not a plan and a user it does not know", async () => {
    const userId = await seedUser("ignored");
    expect(
      await apply(
        { ...snapshot(userId), externalId: "t-shirt", productId: "prod_x" },
        START,
      ),
    ).toEqual({ outcome: "ignored", reason: "not a plan's product" });
    expect(
      await apply({ ...snapshot(userId), externalId: null }, START),
    ).toEqual({ outcome: "ignored", reason: "not a plan's product" });
    // Bought with the product's own link at the provider, not our
    // checkout: nobody to give it to, and somebody is paying. Said loudly.
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await apply({ ...snapshot(userId), userId: null }, START)).toEqual({
      outcome: "ignored",
      reason: "no such user",
    });
    expect(loud).toHaveBeenCalledTimes(1);
    expect(String(loud.mock.calls[0]?.[0])).toContain("bought outside the app");
    // Another deployment's user, or a deleted account: not ours to judge.
    expect(
      await apply({ ...snapshot(userId), userId: randomUUID() }, START),
    ).toEqual({ outcome: "ignored", reason: "no such user" });
    expect(loud).toHaveBeenCalledTimes(1);
    loud.mockRestore();
    expect(await ledger(userId)).toEqual([]);
  });

  it("does not start tracking a subscription that never became active", async () => {
    const userId = await seedUser("never-active");
    for (const status of ["incomplete", "canceled", "something_new"]) {
      const snap = snapshot(userId, { status });
      expect((await apply(snap, START)).outcome).toBe("ignored");
      expect(await subscriptionRow(snap.id)).toBeUndefined();
    }
  });

  it("keeps the user it first wrote, whatever later metadata says", async () => {
    const owner = await seedUser("owner");
    const other = await seedUser("other");
    const snap = snapshot(owner);
    await apply(snap, START);
    await apply({ ...snap, userId: other }, later(START, MINUTE));
    expect((await subscriptionRow(snap.id))?.userId).toBe(owner);
    expect(await ledger(other)).toEqual([]);
  });

  it("never brings a cancelled subscription back", async () => {
    const userId = await seedUser("no-revive");
    const snap = snapshot(userId);
    await apply(snap, START);
    await apply({ ...snap, status: "canceled" }, later(START, DAY));
    // A delayed delivery of an older state.
    expect(await apply(snap, later(START, 2 * DAY))).toEqual({
      outcome: "ignored",
      reason: "already canceled",
    });
    expect((await subscriptionRow(snap.id))?.status).toBe("canceled");
    expect(await ledger(userId)).toHaveLength(2);
  });

  it("does not let an older fetch overwrite a newer one", async () => {
    const userId = await seedUser("stale");
    const snap = snapshot(userId);
    const fetchedEarlier = await databaseNow(db);
    // A fetch that started later is written first...
    await apply({ ...snap, status: "scheduled_cancel" }, START);
    // ...and the earlier one, arriving after it, is dropped.
    expect(await applySnapshot(snap, fetchedEarlier, START)).toEqual({
      outcome: "stale",
    });
    expect((await subscriptionRow(snap.id))?.status).toBe("scheduled_cancel");
  });

  it("gives one user one subscription: a second is refunded and ended", async () => {
    const userId = await seedUser("duplicate");
    const now = new Date();
    const period = {
      periodStart: later(now, -MINUTE),
      periodEnd: addMonths(now, 1),
    };
    mockPutSubscription({
      id: "sub_dup_first",
      userId,
      choice: PLUS,
      status: "active",
      ...period,
    });
    mockPutSubscription({
      id: "sub_dup_second",
      userId,
      choice: PRO,
      status: "active",
      ...period,
    });
    expect(await syncSubscription("sub_dup_first")).toMatchObject({
      outcome: "synced",
    });
    expect(await syncSubscription("sub_dup_second")).toEqual({
      outcome: "duplicate",
      userId,
    });
    expect(
      mockCalls().filter((call) => call.startsWith("refund:")),
    ).toHaveLength(1);
    expect(mockCalls().at(-1)).toBe("cancel:now");
    // Only the first was ever written, and only its credits granted.
    expect(await subscriptionRow("sub_dup_second")).toBeUndefined();
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);

    // Delivered again after the fact: it is cancelled now, nothing to do.
    expect((await syncSubscription("sub_dup_second")).outcome).toBe("ignored");
    expect(
      mockCalls().filter((call) => call.startsWith("refund:")),
    ).toHaveLength(1);
  });

  it("takes a new subscription when the one it held turns out to have ended", async () => {
    const userId = await seedUser("replaced");
    const now = new Date();
    const period = {
      periodStart: later(now, -MINUTE),
      periodEnd: addMonths(now, 1),
    };
    mockPutSubscription({
      id: "sub_old",
      userId,
      choice: PLUS,
      status: "active",
      ...period,
    });
    await syncSubscription("sub_old");
    // It was cancelled at the provider and we never heard.
    mockPutSubscription({
      id: "sub_old",
      userId,
      choice: PLUS,
      status: "canceled",
      canceledAt: now,
      ...period,
    });
    mockPutSubscription({
      id: "sub_new",
      userId,
      choice: PRO,
      status: "active",
      ...period,
    });
    expect(await syncSubscription("sub_new")).toMatchObject({
      outcome: "synced",
    });
    expect(mockCalls().some((call) => call.startsWith("refund:"))).toBe(false);
    expect((await subscriptionRow("sub_old"))?.status).toBe("canceled");
    expect((await subscriptionRow("sub_new"))?.status).toBe("active");
  });
});

describe("the database itself refuses", () => {
  it("a second live subscription for one user", async () => {
    const userId = await seedUser("db-one-sub");
    await apply(snapshot(userId), START);
    await expect(
      db.insert(billingSubscription).values({
        userId,
        source: "mock",
        subscriptionId: `sub_direct_${randomUUID()}`,
        customerId: "cust_x",
        productId: "prod_x",
        plan: "pro",
        interval: "month",
        status: "past_due",
        currentPeriodStart: START,
        currentPeriodEnd: END,
      }),
    ).rejects.toThrow();
    // A cancelled one is history, not a second subscription.
    await db.insert(billingSubscription).values({
      userId,
      source: "mock",
      subscriptionId: `sub_direct_${randomUUID()}`,
      customerId: "cust_x",
      productId: "prod_x",
      plan: "pro",
      interval: "month",
      status: "canceled",
      currentPeriodStart: START,
      currentPeriodEnd: END,
    });
  });

  it("a second month row, a second grant and a second expiry for one month", async () => {
    const userId = await seedUser("db-one-grant");
    await apply(snapshot(userId), START);
    const [month] = await months(userId);
    if (!month) {
      throw new Error("no month");
    }
    await expect(
      db.insert(billingAllowance).values({
        userId,
        subscriptionId: month.subscriptionId,
        cycleStart: month.cycleStart,
        periodStart: month.periodStart,
        periodEnd: month.periodEnd,
        plan: "plus",
        rateMicros: 2000 * C,
        grantedMicros: 2000 * C,
        baseMicros: 0,
        usedBeforeMicros: 0,
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(creditGrant).values({
        userId,
        kind: "subscription",
        amountMicros: 2000 * C,
        allowanceId: month.id,
      }),
    ).rejects.toThrow();
    await db.insert(creditGrant).values({
      userId,
      kind: "subscription_expiry",
      amountMicros: -1,
      allowanceId: month.id,
    });
    await expect(
      db.insert(creditGrant).values({
        userId,
        kind: "subscription_expiry",
        amountMicros: -1,
        allowanceId: month.id,
      }),
    ).rejects.toThrow();
  });

  it("plan credits with the wrong sign or without their month", async () => {
    const userId = await seedUser("db-signs");
    await apply(snapshot(userId), START);
    const [month] = await months(userId);
    for (const row of [
      { kind: "subscription_topup", amountMicros: -5, allowanceId: month?.id },
      { kind: "subscription_expiry", amountMicros: 5, allowanceId: month?.id },
      { kind: "subscription_topup", amountMicros: 5, allowanceId: null },
      { kind: "admin", amountMicros: 5, allowanceId: month?.id },
    ] as const) {
      await expect(
        db.insert(creditGrant).values({ userId, ...row }),
      ).rejects.toThrow();
    }
  });
});

describe("webhooks", () => {
  function delivery(type: string, object: unknown, id = `evt_${randomUUID()}`) {
    const rawBody = JSON.stringify({ id, eventType: type, object });
    const secret = webhookSecret();
    if (!secret) {
      throw new Error("no secret");
    }
    return { id, rawBody, signature: signWebhookBody(rawBody, secret) };
  }

  async function eventRow(eventId: string) {
    const [row] = await db
      .select()
      .from(billingEvent)
      .where(eq(billingEvent.eventId, eventId));
    return row;
  }

  function activeNow(id: string, userId: string, choice = PLUS) {
    const now = new Date();
    mockPutSubscription({
      id,
      userId,
      choice,
      status: "active",
      periodStart: later(now, -MINUTE),
      periodEnd: addMonths(now, 1),
    });
  }

  it("stores nothing that is not signed with the endpoint's secret", async () => {
    const { id, rawBody } = delivery("subscription.paid", { id: "sub_x" });
    expect(await acceptWebhook(rawBody, null)).toBe("bad-signature");
    expect(await acceptWebhook(rawBody, "0".repeat(64))).toBe("bad-signature");
    expect(
      await acceptWebhook(rawBody, signWebhookBody(rawBody, "whsec_wrong")),
    ).toBe("bad-signature");
    expect(await eventRow(id)).toBeUndefined();
  });

  it("refuses a signed body that is not an event", async () => {
    const secret = webhookSecret() as string;
    for (const rawBody of ["", "not json", "{}", '{"id":"evt_1"}']) {
      expect(
        await acceptWebhook(rawBody, signWebhookBody(rawBody, secret)),
      ).toBe("bad-body");
    }
  });

  it("writes the subscription from the provider, not from the payload", async () => {
    const userId = await seedUser("hook");
    activeNow("sub_hook", userId, PRO);
    // The payload claims another plan, another user and a dead status.
    const { id, rawBody, signature } = delivery("subscription.canceled", {
      id: "sub_hook",
      status: "canceled",
      product: { external_id: "max-yearly" },
      metadata: { userId: randomUUID() },
    });
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    expect(await eventRow(id)).toMatchObject({
      status: "processed",
      outcome: "synced",
      type: "subscription.canceled",
      subscriptionId: "sub_hook",
      attempts: 1,
    });
    expect(await subscriptionRow("sub_hook")).toMatchObject({
      userId,
      plan: "pro",
      status: "active",
    });
    expect(await ledger(userId)).toEqual([["subscription", 10_000]]);
  });

  it("takes a delivery once, however often it is sent", async () => {
    const userId = await seedUser("redelivery");
    activeNow("sub_again", userId);
    const { id, rawBody, signature } = delivery("subscription.paid", {
      id: "sub_again",
    });
    for (let index = 0; index < 4; index += 1) {
      expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    }
    const rows = await db
      .select()
      .from(billingEvent)
      .where(eq(billingEvent.eventId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.attempts).toBe(1);
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
  });

  it("reaches the same ledger for every order and repetition of a life's events", async () => {
    // What Creem really sent for one checkout, plus later events, in
    // every order: each one only makes us look at the provider.
    const types = [
      "subscription.paid",
      "checkout.completed",
      "subscription.active",
      "subscription.update",
    ];
    const orders = [
      types,
      [...types].reverse(),
      ["checkout.completed", "subscription.update", "subscription.paid"],
      ["subscription.update", "subscription.update", "subscription.active"],
      [...types, ...types],
    ];
    const ledgers: string[] = [];
    for (const [index, order] of orders.entries()) {
      const userId = await seedUser(`order-${index}`);
      const subId = `sub_order_${index}`;
      activeNow(subId, userId);
      for (const type of order) {
        const object =
          type === "checkout.completed"
            ? { id: "ch_1", subscription: { id: subId } }
            : { id: subId };
        const { rawBody, signature } = delivery(type, object);
        expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
      }
      ledgers.push(JSON.stringify(await ledger(userId)));
      expect(await months(userId)).toHaveLength(1);
    }
    expect(new Set(ledgers)).toEqual(
      new Set([JSON.stringify([["subscription", 2000]])]),
    );
  });

  it("records an event about nothing we track, without working on it", async () => {
    const { id, rawBody, signature } = delivery("refund.created", {
      id: "ref_nothing",
      transaction: { id: "tran_nothing" },
    });
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    expect(await eventRow(id)).toMatchObject({
      status: "ignored",
      subscriptionId: null,
      checkoutId: null,
      attempts: 0,
    });
  });

  it("works on a one-time checkout's event as a credit pack's", async () => {
    // A checkout the provider does not know (yet): kept, to be asked again.
    const { id, rawBody, signature } = delivery("checkout.completed", {
      id: "ch_onetime",
      order: { type: "onetime" },
    });
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    expect(await eventRow(id)).toMatchObject({
      status: "pending",
      subscriptionId: null,
      checkoutId: "ch_onetime",
      attempts: 1,
    });
  });

  it("keeps an event it could not finish, and finishes it later", async () => {
    const userId = await seedUser("retry");
    const { id, rawBody, signature } = delivery("subscription.paid", {
      id: "sub_later",
    });
    // The provider does not know the subscription yet.
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    const pending = await eventRow(id);
    expect(pending).toMatchObject({ status: "pending", attempts: 1 });
    expect(pending?.outcome).toMatch(/does not know the subscription/);
    expect(
      (pending?.nextAttemptAt.getTime() ?? 0) - Date.now(),
    ).toBeGreaterThan(30_000);

    // Not due yet: the scheduler leaves it.
    activeNow("sub_later", userId);
    await processDueEvents();
    expect((await eventRow(id))?.attempts).toBe(1);

    await db
      .update(billingEvent)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(billingEvent.eventId, id));
    await processDueEvents();
    expect(await eventRow(id)).toMatchObject({
      status: "processed",
      attempts: 2,
    });
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
  });

  it("also survives the provider being down, and gives up only after many tries", async () => {
    const userId = await seedUser("give-up");
    activeNow("sub_down", userId);
    const { id, rawBody, signature } = delivery("subscription.paid", {
      id: "sub_down",
    });
    mockFailNext(
      new BillingUpstreamError("Creem (mock) did not answer.", {
        retryable: true,
      }),
    );
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    const row = await eventRow(id);
    if (!row) {
      throw new Error("no event");
    }
    for (let attempt = 2; attempt <= EVENT_MAX_ATTEMPTS; attempt += 1) {
      await db
        .update(billingEvent)
        .set({ nextAttemptAt: sql`now() - interval '1 second'` })
        .where(eq(billingEvent.id, row.id));
      await processEvent(row.id);
    }
    expect(await eventRow(id)).toMatchObject({
      status: "failed",
      attempts: EVENT_MAX_ATTEMPTS,
    });
    expect(loud).toHaveBeenCalled();
    quiet.mockRestore();
    loud.mockRestore();
    // Even then nothing is lost: the daily sweep writes the subscription.
    mockFailNext(null);
    await sweepSubscriptions();
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);
  });

  it("ends a disputed subscription and takes its credits back", async () => {
    const userId = await seedUser("dispute");
    activeNow("sub_disputed", userId);
    await syncSubscription("sub_disputed");
    await spend(userId, 250);
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { id, rawBody, signature } = delivery("dispute.created", {
      id: "disp_1",
      transaction: { id: "tran_1", subscription: "sub_disputed" },
    });
    expect(await acceptWebhook(rawBody, signature)).toBe("accepted");
    loud.mockRestore();
    expect(await eventRow(id)).toMatchObject({
      status: "processed",
      outcome: "disputed: ended",
    });
    expect(mockCalls()).toContain("cancel:now");
    expect((await subscriptionRow("sub_disputed"))?.status).toBe("canceled");
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1750],
    ]);
  });
});

describe("the balance a user is checked against", () => {
  it("settles a month that is due before answering", async () => {
    const userId = await seedUser("lazy");
    const now = new Date();
    // A month that ended two hours ago and was not renewed.
    const snap = snapshot(userId, {
      currentPeriodStart: addMonths(later(now, -2 * 60 * MINUTE), -1),
      currentPeriodEnd: later(now, -2 * 60 * MINUTE),
    });
    await apply(snap, later(snap.currentPeriodStart, MINUTE));
    await spend(userId, 300);
    // Nobody settled it; the ledger still shows the month's credits.
    expect((await readCreditBalance(userId)).remainingMicros).toBe(1700 * C);
    // Sign-up credits arrive with the first read, as for everyone.
    const balance = await getCreditBalance(userId);
    const signup = balance.remainingMicros / C;
    expect(signup).toBeGreaterThanOrEqual(0);
    expect((await ledger(userId)).map(([kind]) => kind)).toEqual([
      "subscription",
      "signup",
      "subscription_expiry",
    ]);
    // Looking as an admin never writes.
    expect((await readCreditBalance(userId)).remainingMicros).toBe(signup * C);
  });

  it("measures a subscriber's meter from the start of their month", async () => {
    const userId = await seedUser("meter");
    await getCreditBalance(userId);
    const signup = await remaining(userId);
    // Years of history before this month.
    await give(userId, 50_000);
    await spend(userId, 50_000 + signup);
    const now = new Date();
    mockPutSubscription({
      id: "sub_meter",
      userId,
      choice: PLUS,
      status: "active",
      periodStart: later(now, -DAY),
      periodEnd: addMonths(later(now, -DAY), 1),
    });
    await syncSubscription("sub_meter");
    await spend(userId, 320);

    expect(await getCreditBalance(userId)).toEqual({
      grantedMicros: 2000 * C,
      usedMicros: 320 * C,
      remainingMicros: 1680 * C,
    });
    expect(await getUserPlan(userId, { isAdmin: false })).toEqual({
      plan: { id: "plus", name: "Plus" },
      offer: "buy-credits",
    });
    // The ledger itself still holds everything.
    expect((await readCreditBalance(userId)).usedMicros).toBe(
      (50_000 + signup + 320) * C,
    );
  });

  it("is the Free plan's for everyone else", async () => {
    const userId = await seedUser("free");
    expect(await getUserPlan(userId, { isAdmin: false })).toEqual({
      plan: { id: "free", name: "Free" },
      offer: "upgrade",
    });
    const balance = await getCreditBalance(userId);
    expect(balance.usedMicros).toBe(0);
    expect(balance.grantedMicros).toBe(balance.remainingMicros);
  });
});

describe("what the user does with their plan", () => {
  const account = async (label: string) => {
    const id = await seedUser(label);
    const [row] = await db
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, id));
    return { id, email: row?.email ?? "" };
  };

  async function subscribe(who: { id: string; email: string }, choice = PLUS) {
    const url = await startCheckout(who, choice);
    const checkoutId = new URL(url, "http://localhost").searchParams.get(
      "checkout",
    ) as string;
    const back = await payMockCheckout(who.id, checkoutId);
    return { checkoutId, back };
  }

  it("buys a plan through the checkout and has its credits on return", async () => {
    const who = await account("checkout");
    const url = await startCheckout(who, PRO);
    expect(url).toMatch(/^\/settings\/billing\/mock-checkout\?checkout=/);
    const checkoutId = new URL(url, "http://localhost").searchParams.get(
      "checkout",
    ) as string;

    // Not paid yet: nothing, and the return page says so.
    expect(await confirmCheckout(who.id, checkoutId)).toBe("pending");
    expect(await getSubscriptionView(who.id)).toBeNull();

    // Someone else cannot pay it, nor confirm it.
    const stranger = await account("stranger");
    expect(await payMockCheckout(stranger.id, checkoutId)).toBeNull();

    const back = await payMockCheckout(who.id, checkoutId);
    expect(back).toContain("/settings/billing?checkout_id=");
    expect(await confirmCheckout(who.id, checkoutId)).toBe("active");
    expect(await confirmCheckout(stranger.id, checkoutId)).toBe("pending");
    expect(await getSubscriptionView(who.id)).toMatchObject({
      plan: "pro",
      interval: "month",
      state: "active",
      pending: null,
    });
    expect(await ledger(who.id)).toEqual([["subscription", 10_000]]);
    expect(await ledger(stranger.id)).toEqual([]);
    // Paid once only.
    expect(await payMockCheckout(who.id, checkoutId)).toBeNull();
  });

  it("refuses a second plan to someone who has one", async () => {
    const who = await account("second");
    await subscribe(who);
    await expect(startCheckout(who, PRO)).rejects.toMatchObject({
      code: "alreadySubscribed",
    });
    expect(
      mockCalls().filter((call) => call.startsWith("checkout:")),
    ).toHaveLength(1);
  });

  it("upgrades now and tops up; a lower plan waits for the period's end", async () => {
    const who = await account("change");
    await subscribe(who, PLUS);

    expect(await changePlan(who.id, PRO)).toBe("changed");
    expect(mockCalls()).toContain("change:pro-monthly:charge");
    expect(await getSubscriptionView(who.id)).toMatchObject({ plan: "pro" });
    const entries = await ledger(who.id);
    expect(entries[0]).toEqual(["subscription", 2000]);
    expect(entries[1]?.[0]).toBe("subscription_topup");
    // Bought seconds ago: all but nothing of the month is still ahead.
    expect(entries[1]?.[1]).toBeGreaterThanOrEqual(7999);

    expect(await changePlan(who.id, PLUS)).toBe("scheduled");
    expect(await getSubscriptionView(who.id)).toMatchObject({
      plan: "pro",
      pending: { plan: "plus", interval: "month" },
    });
    // Nothing was sent to the provider for it.
    expect(
      mockCalls().filter((call) => call.startsWith("change:")),
    ).toHaveLength(1);

    // Changing their mind, either way.
    await keepCurrentPlan(who.id);
    expect((await getSubscriptionView(who.id))?.pending).toBeNull();
    await changePlan(who.id, PLUS);
    expect(await changePlan(who.id, PRO)).toBe("unchanged");
    expect((await getSubscriptionView(who.id))?.pending).toBeNull();
  });

  it("cancels at the period's end, and resumes until then", async () => {
    const who = await account("cancel");
    await subscribe(who, PRO);
    await changePlan(who.id, PLUS);

    await cancelPlan(who.id, SILENT);
    expect(mockCalls()).toContain("cancel:period-end");
    expect(await getSubscriptionView(who.id)).toMatchObject({
      state: "ending",
      // A plan that is ending has no later change.
      pending: null,
    });
    // The credits stay until the period ends.
    expect(await remaining(who.id)).toBe(10_000);
    // An ending plan is resumed first, then changed.
    await expect(changePlan(who.id, PLUS)).rejects.toMatchObject({
      code: "ending",
    });
    // Cancelling again is nothing.
    await cancelPlan(who.id, SILENT);
    expect(
      mockCalls().filter((call) => call.startsWith("cancel:")),
    ).toHaveLength(1);

    await resumePlan(who.id);
    expect(await getSubscriptionView(who.id)).toMatchObject({
      state: "active",
    });
    await expect(resumePlan(who.id)).rejects.toMatchObject({
      code: "notEnding",
    });
  });

  it("ends a plan whose payment failed at once, and asks for the card first", async () => {
    const who = await account("failed");
    await subscribe(who);
    await stepMockSubscription(who.id, "fail-payment");
    expect(await getSubscriptionView(who.id)).toMatchObject({
      state: "payment-failed",
    });
    await expect(changePlan(who.id, PRO)).rejects.toMatchObject({
      code: "paymentFailed",
    });
    await cancelPlan(who.id, SILENT);
    expect(mockCalls().at(-1)).toBe("cancel:now");
    expect(await getSubscriptionView(who.id)).toBeNull();
    expect((await getUserPlan(who.id, { isAdmin: false })).plan).toEqual({
      id: "free",
      name: "Free",
    });
  });

  it("stores what the provider says even when the change failed half-way", async () => {
    const who = await account("half");
    await subscribe(who);
    mockFailNext(
      new BillingUpstreamError("Creem (mock) timed out.", { retryable: true }),
    );
    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(changePlan(who.id, PRO)).rejects.toBeInstanceOf(
      BillingUpstreamError,
    );
    loud.mockRestore();
    mockFailNext(null);
    expect(await getSubscriptionView(who.id)).toMatchObject({ plan: "plus" });
    expect(await ledger(who.id)).toEqual([["subscription", 2000]]);
  });

  it("refuses everything to someone without a plan", async () => {
    const who = await account("none");
    for (const act of [
      () => changePlan(who.id, PRO),
      () => keepCurrentPlan(who.id),
      () => cancelPlan(who.id, SILENT),
      () => resumePlan(who.id),
      () => portalUrl(who.id),
    ]) {
      await expect(act()).rejects.toBeInstanceOf(BillingRefusal);
    }
  });

  it("opens the portal for the user's own customer", async () => {
    const who = await account("portal");
    await subscribe(who);
    const row = await db
      .select({ customerId: billingSubscription.customerId })
      .from(billingSubscription)
      .where(eq(billingSubscription.userId, who.id));
    expect(await portalUrl(who.id)).toBe("/settings/billing");
    expect(mockCalls().at(-1)).toBe(`portal:${row[0]?.customerId}`);
  });

  it("moves through a renewal, a refund and the end of a cancelled plan", async () => {
    const who = await account("life");
    await subscribe(who);

    await stepMockSubscription(who.id, "renew");
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -2000],
      ["subscription", 2000],
    ]);

    await spend(who.id, 700);
    await stepMockSubscription(who.id, "refund");
    expect((await ledger(who.id)).at(-1)).toEqual([
      "subscription_expiry",
      -1300,
    ]);
    // Refunded, but still subscribed: the plan shows, the credits do not.
    expect(await getSubscriptionView(who.id)).toMatchObject({
      state: "active",
    });
    expect(await remaining(who.id)).toBe(0);

    await cancelPlan(who.id, SILENT);
    await stepMockSubscription(who.id, "renew");
    expect(await getSubscriptionView(who.id)).toBeNull();
  });

  it("ends the subscription before an account is deleted, or refuses", async () => {
    const who = await account("delete");
    await subscribe(who);
    mockFailNext(
      new BillingUpstreamError("Creem (mock) did not answer.", {
        retryable: true,
      }),
    );
    await expect(endSubscriptionForDeletedAccount(who.id)).rejects.toThrow();
    mockFailNext(null);

    await endSubscriptionForDeletedAccount(who.id);
    expect(mockCalls().at(-1)).toBe("cancel:now");
    // Already ended at the provider (we had not heard): that is fine too.
    await endSubscriptionForDeletedAccount(who.id);
    // Nothing to do for an account without a plan.
    await endSubscriptionForDeletedAccount((await account("delete-free")).id);
  });
});

describe("the scheduler's passes", () => {
  function endingIn(
    id: string,
    userId: string,
    ms: number,
    choice: PlanChoice = PRO,
  ) {
    const periodEnd = later(new Date(), ms);
    mockPutSubscription({
      id,
      userId,
      choice,
      status: "active",
      periodStart: addMonths(periodEnd, choice.interval === "year" ? -12 : -1),
      periodEnd,
    });
  }

  async function setPending(subscriptionId: string, choice: PlanChoice) {
    await db
      .update(billingSubscription)
      .set({ pendingPlan: choice.plan, pendingInterval: choice.interval })
      .where(eq(billingSubscription.subscriptionId, subscriptionId));
  }

  it("sends a waiting change in the last hour before the renewal, and only then", async () => {
    const early = await seedUser("pending-early");
    const due = await seedUser("pending-due");
    const late = await seedUser("pending-late");
    endingIn("sub_early", early, PENDING_CHANGE_LEAD_MS + 10 * MINUTE);
    endingIn("sub_due", due, 30 * MINUTE);
    // Too close to the renewal: sending it now could charge twice.
    endingIn("sub_late", late, 2 * MINUTE);
    for (const id of ["sub_early", "sub_due", "sub_late"]) {
      await syncSubscription(id);
      await setPending(id, PLUS);
    }

    expect(await applyDuePendingChanges()).toBe(1);
    expect(mockCalls().filter((call) => call.startsWith("change:"))).toEqual([
      "change:plus-monthly:none",
    ]);
    expect(await subscriptionRow("sub_due")).toMatchObject({
      plan: "plus",
      pendingPlan: null,
      pendingInterval: null,
    });
    for (const id of ["sub_early", "sub_late"]) {
      expect(await subscriptionRow(id)).toMatchObject({
        plan: "pro",
        pendingPlan: "plus",
      });
    }
    // The month already granted keeps its credits; nothing is added.
    expect(await ledger(due)).toEqual([["subscription", 10_000]]);
    // Running again sends nothing twice.
    expect(await applyDuePendingChanges()).toBe(0);
  });

  it("does not send a waiting change after the period renewed meanwhile", async () => {
    const userId = await seedUser("pending-renewed");
    endingIn("sub_renewed", userId, 30 * MINUTE);
    await syncSubscription("sub_renewed");
    await setPending("sub_renewed", PLUS);
    // The provider renewed early; our row still shows the old period.
    endingIn("sub_renewed", userId, 20 * DAY);
    expect(await applyDuePendingChanges()).toBe(0);
    expect(mockCalls().some((call) => call.startsWith("change:"))).toBe(false);
    // The change still waits, for the next renewal.
    expect((await subscriptionRow("sub_renewed"))?.pendingPlan).toBe("plus");
  });

  it("asks about a subscription whose period ended, so a lost renewal is made good in minutes", async () => {
    const userId = await seedUser("overdue");
    const now = new Date();
    // The period ended ten minutes ago; inside the wait for the renewal.
    const ended = later(now, -10 * MINUTE);
    const period = { periodStart: addMonths(ended, -1), periodEnd: ended };
    // Heard of while the period was in force, as any subscription is.
    await apply(
      {
        ...snapshot(userId, {
          currentPeriodStart: period.periodStart,
          currentPeriodEnd: period.periodEnd,
        }),
        id: "sub_overdue",
      },
      later(ended, -DAY),
    );
    await spend(userId, 600);
    // The provider has not renewed it yet, and we asked a moment ago.
    mockPutSubscription({
      id: "sub_overdue",
      userId,
      choice: PLUS,
      status: "active",
      ...period,
    });
    await syncOverdueSubscriptions();
    expect(await ledger(userId)).toEqual([["subscription", 2000]]);

    // The provider renewed it, and the webhook never came.
    mockPutSubscription({
      id: "sub_overdue",
      userId,
      choice: PLUS,
      status: "active",
      periodStart: ended,
      periodEnd: addMonths(ended, 1),
    });
    await db
      .update(billingSubscription)
      .set({ syncedAt: later(now, -OVERDUE_SYNC_EVERY_MS - MINUTE) })
      .where(eq(billingSubscription.subscriptionId, "sub_overdue"));
    expect(await syncOverdueSubscriptions()).toBeGreaterThanOrEqual(1);
    // The old month closed and the new one granted, with no gap between.
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -1400],
      ["subscription", 2000],
    ]);
    expect(await remaining(userId)).toBe(2000);
    // Its period is in the future again: nothing more to ask.
    const row = await subscriptionRow("sub_overdue");
    expect(row && row.currentPeriodEnd > now).toBe(true);
  });

  it("finds in the daily sweep what no webhook ever told it", async () => {
    const unheard = await seedUser("sweep-new");
    const changed = await seedUser("sweep-changed");
    const gone = await seedUser("sweep-gone");
    endingIn("sub_unheard", unheard, 20 * DAY, PLUS);
    endingIn("sub_changed", changed, 20 * DAY, PLUS);
    endingIn("sub_gone", gone, 20 * DAY, PLUS);
    await syncSubscription("sub_changed");
    await syncSubscription("sub_gone");
    // Cancelled at the provider, and nobody told us.
    mockPutSubscription({
      id: "sub_changed",
      userId: changed,
      choice: PLUS,
      status: "canceled",
      periodStart: later(new Date(), -DAY),
      periodEnd: later(new Date(), 20 * DAY),
      canceledAt: new Date(),
    });
    mockRemoveSubscription("sub_gone");

    const loud = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const summary = await sweepSubscriptions();
    loud.mockRestore();
    expect(summary.seen).toBe(2);
    expect(summary.failed).toBe(0);
    expect(summary.missing).toContain("sub_gone");

    expect(await ledger(unheard)).toEqual([["subscription", 2000]]);
    expect((await subscriptionRow("sub_changed"))?.status).toBe("canceled");
    expect(await ledger(changed)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -2000],
    ]);
    // The one the provider forgot keeps what it paid for, and no more.
    expect((await subscriptionRow("sub_gone"))?.status).toBe("active");
    expect(await ledger(gone)).toEqual([["subscription", 2000]]);
  });

  it("settles months that came due for users who are not looking", async () => {
    const userId = await seedUser("scheduler-settle");
    const snap = snapshot(userId, {
      currentPeriodStart: later(new Date(), -40 * DAY),
      currentPeriodEnd: later(new Date(), -9 * DAY),
    });
    await apply(snap, snap.currentPeriodStart);
    expect(await ledger(userId)).toHaveLength(1);
    expect(await settleDueAllowances()).toBeGreaterThanOrEqual(1);
    expect(await ledger(userId)).toEqual([
      ["subscription", 2000],
      ["subscription_expiry", -2000],
    ]);
  });

  it("lets a banned account's subscription end with its period", async () => {
    const forGood = await seedUser("ban-forever");
    const briefly = await seedUser("ban-briefly");
    endingIn("sub_ban_forever", forGood, 20 * DAY);
    endingIn("sub_ban_briefly", briefly, 20 * DAY);
    await syncSubscription("sub_ban_forever");
    await syncSubscription("sub_ban_briefly");
    await db.insert(userBan).values([
      { userId: forGood, reason: "test" },
      // Lifted long before the period ends: nothing to do.
      { userId: briefly, reason: "test", expiresAt: later(new Date(), DAY) },
    ]);
    expect(await endSubscriptionsOfBannedUsers()).toBe(1);
    expect((await subscriptionRow("sub_ban_forever"))?.status).toBe(
      "scheduled_cancel",
    );
    expect((await subscriptionRow("sub_ban_briefly"))?.status).toBe("active");
    // Once is enough.
    expect(await endSubscriptionsOfBannedUsers()).toBe(0);
  });
});

describe("deleting an account", () => {
  it("takes its subscription rows, months and plan credits with it, keeping its revenue history anonymously", async () => {
    const userId = await seedUser("cascade");
    const snap = snapshot(userId);
    await apply(snap, START);
    const archived = await db.transaction(async (tx) => {
      await tx.delete(user).where(eq(user.id, userId));
      // What the revenue figures keep (a trigger on `user`), made in the
      // deletion's transaction (stamped with its time), anonymously; then
      // removed, as test accounts are not history.
      const result = await tx.execute<Record<string, unknown>>(sql`
        select a.id, a.signed_up_at is not null as signed_up, m.source,
          m.plan, m.interval, m.mrr_cents, m.period_start
        from revenue_archive_account a
        join revenue_archive_month m on m.account_id = a.id
        where a.deleted_at = now()`);
      await tx.execute(
        sql`delete from revenue_archive_account where deleted_at = now()`,
      );
      return result.rows;
    });
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatchObject({
      signed_up: true,
      source: "mock",
      plan: "plus",
      interval: "month",
      mrr_cents: 2000,
    });
    expect(archived[0]?.id).not.toBe(userId);
    expect(new Date(String(archived[0]?.period_start))).toEqual(START);
    expect(await subscriptionRow(snap.id)).toBeUndefined();
    expect(await months(userId)).toEqual([]);
    const grants = await db
      .select()
      .from(creditGrant)
      .where(and(eq(creditGrant.userId, userId)));
    expect(grants).toEqual([]);
  });
});

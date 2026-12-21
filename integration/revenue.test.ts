import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import {
  billingAllowance,
  billingSubscription,
  creditPackOrder,
} from "@/db/schema/billing";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import type { RevenueRange } from "@/lib/admin/filters";
import {
  type AdminRevenue,
  getAdminRevenue,
  getRevenueHeadline,
} from "@/lib/admin/revenue";
import type { AdminContext } from "@/lib/auth/session";
import { billingSource } from "@/lib/billing/config";
import {
  type BillingInterval,
  monthlyRecurringCents,
  type PlanId,
} from "@/lib/billing/plans";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));
// The admin gate is tested in `admin.test.ts`; here, the figures.
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  assertAdmin: () => undefined,
}));

/*
 * The revenue figures from a known history of paid months. Time is far in
 * the future so that nothing else in the database falls in the window;
 * every additive figure is still compared with what was there before the
 * seed (`delta`), so a dev server sharing the database changes nothing.
 */

const NOW = new Date("2031-07-15T12:00:00Z");
const admin = {} as AdminContext;
const userIds: string[] = [];

const at = (iso: string) => new Date(`${iso}T00:00:00Z`);

interface Month {
  start: string;
  end: string;
  plan: PlanId;
  interval?: BillingInterval;
  /** Closed: at its end unless given. Open months are not settled. */
  settled?: string | false;
  /** Leave `mrr_cents` empty, as on months granted before it existed. */
  noMrr?: boolean;
}

async function seedUser(label: string, createdAt: string) {
  const [row] = await db
    .insert(user)
    .values({
      name: label,
      email: uniqueEmail(label),
      emailVerified: true,
      createdAt: at(createdAt),
    })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

const seeded: { userId: string; month: Month }[] = [];

async function subscribe(
  userId: string,
  months: Month[],
  sub: {
    status: string;
    pending?: { plan: PlanId; interval: BillingInterval };
  },
) {
  const last = months.at(-1);
  const first = months[0];
  if (!(last && first)) {
    throw new Error("no months");
  }
  const interval = first.interval ?? "month";
  const [row] = await db
    .insert(billingSubscription)
    .values({
      userId,
      source: billingSource(),
      subscriptionId: `sub_revenue_${randomUUID()}`,
      customerId: `cust_revenue_${userId}`,
      productId: "prod_revenue",
      plan: last.plan,
      interval,
      status: sub.status,
      currentPeriodStart: at(last.start),
      currentPeriodEnd: at(last.end),
      pendingPlan: sub.pending?.plan ?? null,
      pendingInterval: sub.pending?.interval ?? null,
    })
    .returning({ id: billingSubscription.id });
  if (!row) {
    throw new Error("no subscription");
  }
  for (const month of months) {
    const settledAt =
      month.settled === false ? null : at(month.settled ?? month.end);
    await db.insert(billingAllowance).values({
      userId,
      subscriptionId: row.id,
      cycleStart: at(month.start),
      periodStart: at(month.start),
      periodEnd: at(month.end),
      plan: month.plan,
      rateMicros: 0,
      grantedMicros: 0,
      baseMicros: 0,
      usedBeforeMicros: 0,
      mrrCents: month.noMrr
        ? null
        : monthlyRecurringCents({
            plan: month.plan,
            interval: month.interval ?? "month",
          }),
      settledAt,
      expiredMicros: settledAt ? 0 : null,
    });
    seeded.push({ userId, month });
  }
}

/** Monthly rows from `from` for `count` months, the last one open. */
function monthly(
  from: string,
  count: number,
  plan: PlanId,
  extra: Partial<Month> = {},
  open = true,
): Month[] {
  const start = at(from);
  return Array.from({ length: count }, (_, index) => {
    const begin = new Date(start);
    begin.setUTCMonth(start.getUTCMonth() + index);
    const finish = new Date(start);
    finish.setUTCMonth(start.getUTCMonth() + index + 1);
    const day = (date: Date) => date.toISOString().slice(0, 10);
    return {
      start: day(begin),
      end: day(finish),
      plan,
      ...extra,
      ...(open && index === count - 1 ? { settled: false as const } : {}),
    };
  });
}

/** The default range (12 months to now), the last 30 days, and April. */
const RANGES = {
  year: { preset: "12m" },
  month: { preset: "30d" },
  april: { from: "2031-04-01", to: "2031-04-30" },
  // B (Max) leaves on Jun 10.
  mayJune: { from: "2031-05-01", to: "2031-06-30" },
} satisfies Record<string, RevenueRange>;

type Figures = Record<keyof typeof RANGES, AdminRevenue> & {
  headline: Awaited<ReturnType<typeof getRevenueHeadline>>;
};

async function figures(): Promise<Figures> {
  const [year, month, april, mayJune, headline] = await Promise.all([
    getAdminRevenue(admin, RANGES.year, NOW),
    getAdminRevenue(admin, RANGES.month, NOW),
    getAdminRevenue(admin, RANGES.april, NOW),
    getAdminRevenue(admin, RANGES.mayJune, NOW),
    getRevenueHeadline(admin, NOW),
  ]);
  return { year, month, april, mayJune, headline };
}

let beforeAll_: Figures;
let afterAll_: Figures;
let before: AdminRevenue;
let after: AdminRevenue;

beforeAll(async () => {
  beforeAll_ = await figures();
  before = beforeAll_.year;

  // A: free on Dec 20, Plus from Jan 5 (within 30 days), still paying.
  const a = await seedUser("revenue-a", "2030-12-20");
  await subscribe(a, monthly("2031-01-05", 7, "plus"), {
    status: "active",
    pending: { plan: "plus", interval: "year" },
  });
  // B: Pro from Feb 10 (71 days after signing up), Max from Apr 10,
  // cancelled: the last month ends Jun 10.
  const b = await seedUser("revenue-b", "2030-12-01");
  await subscribe(
    b,
    [
      ...monthly("2031-02-10", 2, "pro", {}, false),
      ...monthly("2031-04-10", 2, "max", {}, false),
    ],
    { status: "canceled" },
  );
  // C: Plus yearly from Jan 20, cancelled at the period's end; months
  // granted before `mrr_cents` existed.
  const c = await seedUser("revenue-c", "2031-01-15");
  await subscribe(
    c,
    monthly("2031-01-20", 6, "plus", { interval: "year", noMrr: true }),
    { status: "scheduled_cancel" },
  );
  // D: Plus Sep 5 to Nov 5, gone, back from Mar 5.
  const d = await seedUser("revenue-d", "2030-09-01");
  await subscribe(
    d,
    [
      ...monthly("2030-09-05", 2, "plus", {}, false),
      ...monthly("2031-03-05", 5, "plus"),
    ],
    { status: "active" },
  );
  // E: Max from May 2 (31 days after signing up), Plus from Jun 2.
  const e = await seedUser("revenue-e", "2031-04-01");
  await subscribe(
    e,
    [
      ...monthly("2031-05-02", 1, "max", {}, false),
      ...monthly("2031-06-02", 2, "plus"),
    ],
    { status: "active" },
  );
  // F: free, signed up Jun 1. G: signed up Jul 1, too recent to judge.
  const f = await seedUser("revenue-f", "2031-06-01");
  await seedUser("revenue-g", "2031-07-01");
  // H: signed up Jun 5, Plus from Jun 10, card failing now.
  const h = await seedUser("revenue-h", "2031-06-05");
  await subscribe(h, monthly("2031-06-10", 2, "plus"), {
    status: "past_due",
  });

  // AI cost: $1 by A (on Plus), $0.50 by F (free).
  for (const [userId, cost] of [
    [a, 1_000_000_000],
    [f, 500_000_000],
  ] as const) {
    await db.insert(toolCharge).values({
      userId,
      chargeKey: `revenue:${randomUUID()}`,
      toolName: "test",
      operation: "test",
      units: 1,
      pricePerThousandNanoUsd: 0,
      costNanoUsd: cost,
      creditMarkupBps: 0,
      creditMicros: 0,
      createdAt: at("2031-07-01"),
    });
  }

  // A pack of $10 on Jul 1, half refunded on Jul 2.
  const [order] = await db
    .insert(creditPackOrder)
    .values({
      userId: a,
      source: billingSource(),
      checkoutId: `ch_revenue_${randomUUID()}`,
      pack: "credits-1000",
      creditMicros: 1_000_000_000,
      priceCents: 1000,
      status: "paid",
      transactionId: "tran_revenue",
      paidAt: at("2031-07-01"),
    })
    .returning({ id: creditPackOrder.id });
  await db.insert(creditGrant).values({
    userId: a,
    kind: "credit_pack_refund",
    amountMicros: -500_000_000,
    packOrderId: order?.id ?? null,
    createdAt: at("2031-07-02"),
  });

  afterAll_ = await figures();
  after = afterAll_.year;
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
});

const delta = (
  pick: (revenue: AdminRevenue) => number,
  range: keyof typeof RANGES = "year",
) => pick(afterAll_[range]) - pick(beforeAll_[range]);

describe("revenue figures", () => {
  it("adds up MRR and subscribers at the range's end and start", () => {
    // A, D, E, H on Plus monthly; C on Plus yearly (from the list price).
    expect(delta((r) => r.mrrCents)).toBe(4 * 2000 + 1667);
    expect(delta((r) => r.subscribers)).toBe(5);
    // Aug 1, 2030: nobody yet.
    expect(delta((r) => r.start.mrrCents)).toBe(0);
    // The overview's: 30 days ago (Jun 15) A, C, D, E and H. B ended Jun 10.
    expect(
      afterAll_.headline.previous.mrrCents -
        beforeAll_.headline.previous.mrrCents,
    ).toBe(4 * 2000 + 1667);
  });

  it("covers a past range: its end against its start, nothing at risk", () => {
    expect(afterAll_.april.window).toMatchObject({
      firstDay: "2031-04-01",
      lastDay: "2031-04-30",
      bucket: "day",
      current: false,
    });
    expect(afterAll_.april.periods).toHaveLength(30);
    expect(afterAll_.april.atRisk).toBeNull();
    // Apr 1: A, C, D (Plus) and B (Pro). May 1: B on Max since Apr 10.
    expect(delta((r) => r.start.mrrCents, "april")).toBe(
      2 * 2000 + 1667 + 10_000,
    );
    expect(delta((r) => r.mrrCents, "april")).toBe(2 * 2000 + 1667 + 20_000);
    // The upgrade, on the day it happened.
    const day = (r: AdminRevenue) =>
      r.periods.find((p) => p.start === "2031-04-10")?.expansionCents ?? 0;
    expect(delta(day, "april")).toBe(10_000);
    expect(
      delta(
        (r) => r.periods.reduce((sum, p) => sum + p.expansionCents, 0),
        "april",
      ),
    ).toBe(10_000);
  });

  it("sorts the twelve months' movements", () => {
    const month = (key: string) => {
      const index = after.periods.findIndex((p) => p.start.slice(0, 7) === key);
      const was = before.periods[index];
      const now = after.periods[index];
      if (!(was && now)) {
        throw new Error(`no month ${key}`);
      }
      return {
        new: now.newCents - was.newCents,
        expansion: now.expansionCents - was.expansionCents,
        reactivation: now.reactivationCents - was.reactivationCents,
        contraction: now.contractionCents - was.contractionCents,
        churn: now.churnCents - was.churnCents,
        newSubscribers: now.newSubscribers - was.newSubscribers,
        churned: now.churnedSubscribers - was.churnedSubscribers,
        packs: now.packCents - was.packCents,
      };
    };
    const quiet = {
      new: 0,
      expansion: 0,
      reactivation: 0,
      contraction: 0,
      churn: 0,
      newSubscribers: 0,
      churned: 0,
      packs: 0,
    };
    expect(after.periods.map((p) => p.start.slice(0, 7))).toEqual([
      "2030-08",
      "2030-09",
      "2030-10",
      "2030-11",
      "2030-12",
      "2031-01",
      "2031-02",
      "2031-03",
      "2031-04",
      "2031-05",
      "2031-06",
      "2031-07",
    ]);
    expect(month("2030-09")).toEqual({
      ...quiet,
      new: 2000,
      newSubscribers: 1,
    });
    expect(month("2030-11")).toEqual({ ...quiet, churn: 2000, churned: 1 });
    expect(month("2031-01")).toEqual({
      ...quiet,
      new: 2000 + 1667,
      newSubscribers: 2,
    });
    expect(month("2031-02")).toEqual({
      ...quiet,
      new: 10_000,
      newSubscribers: 1,
    });
    expect(month("2031-03")).toEqual({ ...quiet, reactivation: 2000 });
    expect(month("2031-04")).toEqual({ ...quiet, expansion: 10_000 });
    expect(month("2031-05")).toEqual({
      ...quiet,
      new: 20_000,
      newSubscribers: 1,
    });
    expect(month("2031-06")).toEqual({
      ...quiet,
      new: 2000,
      newSubscribers: 1,
      contraction: 18_000,
      churn: 20_000,
      churned: 1,
    });
    expect(month("2031-07")).toEqual({ ...quiet, packs: 500 });
  });

  it("follows each first-paid month's subscribers", () => {
    const cohort = (key: string) =>
      after.retentionCohorts.find((c) => c.month === key);
    expect(cohort("2030-09")).toMatchObject({ size: 1, startMrrCents: 2000 });
    // D: paying, paying, gone for four months, back from March.
    expect(cohort("2030-09")?.cells.map((c) => c.subscribers)).toEqual([
      1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1,
    ]);
    // A and C: six offsets reached by both (C's seventh is after now).
    expect(cohort("2031-01")).toMatchObject({ size: 2, startMrrCents: 3667 });
    expect(cohort("2031-01")?.cells.map((c) => c.subscribers)).toEqual([
      2, 2, 2, 2, 2, 2,
    ]);
    // B: Pro, Pro, Max, Max, gone.
    expect(cohort("2031-02")?.cells.map((c) => c.mrrCents)).toEqual([
      10_000, 10_000, 20_000, 20_000, 0, 0,
    ]);
    expect(cohort("2031-05")?.cells.map((c) => c.mrrCents)).toEqual([
      20_000, 2000, 2000,
    ]);
    expect(cohort("2031-06")?.cells.map((c) => c.mrrCents)).toEqual([
      2000, 2000,
    ]);
  });

  it("counts free-to-paid conversion by sign-up month", () => {
    const cohort = (key: string) => {
      const now = after.conversionCohorts.find((c) => c.month === key);
      const was = before.conversionCohorts.find((c) => c.month === key);
      return {
        signups: (now?.signups ?? 0) - (was?.signups ?? 0),
        matured: (now?.matured ?? 0) - (was?.matured ?? 0),
        paidWithin30d: (now?.paidWithin30d ?? 0) - (was?.paidWithin30d ?? 0),
        paid: (now?.paid ?? 0) - (was?.paid ?? 0),
      };
    };
    expect(cohort("2030-09")).toEqual({
      signups: 1,
      matured: 1,
      paidWithin30d: 1,
      paid: 1,
    });
    expect(cohort("2030-12")).toEqual({
      signups: 2,
      matured: 2,
      paidWithin30d: 1,
      paid: 2,
    });
    expect(cohort("2031-04")).toEqual({
      signups: 1,
      matured: 1,
      paidWithin30d: 0,
      paid: 1,
    });
    expect(cohort("2031-06")).toEqual({
      signups: 2,
      matured: 2,
      paidWithin30d: 1,
      paid: 1,
    });
    expect(cohort("2031-07")).toEqual({
      signups: 1,
      matured: 0,
      paidWithin30d: 0,
      paid: 0,
    });
    // Sign-ups in the range whose 30 days are over: all but G. Paid
    // within them: A, C, D and H.
    expect(delta((r) => r.conversion.signups)).toBe(7);
    expect(delta((r) => r.conversion.paid)).toBe(4);
  });

  it("weighs the last 30 days' revenue against AI cost", () => {
    // The 30 days are whole UTC days, today included: from Jun 16.
    const from = at("2031-06-16").getTime();
    // Each month counts for the share of it inside the window.
    let earned = 0;
    for (const { month } of seeded) {
      const start = at(month.start).getTime();
      const end = at(month.end).getTime();
      const finish =
        month.settled === false
          ? Number.POSITIVE_INFINITY
          : Math.min(end, at(month.settled ?? month.end).getTime());
      const overlap = Math.min(finish, NOW.getTime()) - Math.max(start, from);
      if (overlap > 0) {
        earned +=
          (monthlyRecurringCents({
            plan: month.plan,
            interval: month.interval ?? "month",
          }) *
            overlap) /
          (end - start);
      }
    }
    const last30 = (pick: (r: AdminRevenue) => number) => delta(pick, "month");
    expect(last30((r) => r.totals.revenueCents)).toBeCloseTo(earned + 500, -1);
    expect(last30((r) => r.totals.packCents)).toBe(500);
    expect(last30((r) => r.totals.packOrders)).toBe(1);
    expect(last30((r) => r.totals.costNanoUsd)).toBe(1_500_000_000);
    expect(last30((r) => r.totals.freeCostNanoUsd)).toBe(500_000_000);
    const plusMonthly = (r: AdminRevenue) =>
      r.plans.find((p) => p.plan === "plus" && p.interval === "month");
    expect(last30((r) => plusMonthly(r)?.subscribers ?? 0)).toBe(4);
    expect(last30((r) => plusMonthly(r)?.mrrCents ?? 0)).toBe(8000);
    expect(last30((r) => plusMonthly(r)?.subscribersInRange ?? 0)).toBe(4);
    expect(last30((r) => plusMonthly(r)?.costNanoUsd ?? 0)).toBe(1_000_000_000);
    // The year's pack sales land in July's period.
    expect(delta((r) => r.periods.at(-1)?.packCents ?? 0)).toBe(500);
  });

  it("lists what is at risk", () => {
    expect(delta((r) => r.atRisk?.canceling.subscribers ?? 0)).toBe(1);
    expect(delta((r) => r.atRisk?.canceling.mrrCents ?? 0)).toBe(1667);
    expect(delta((r) => r.atRisk?.paymentFailing.subscribers ?? 0)).toBe(1);
    expect(delta((r) => r.atRisk?.paymentFailing.mrrCents ?? 0)).toBe(2000);
    expect(delta((r) => r.atRisk?.pendingChanges.subscribers ?? 0)).toBe(1);
    expect(delta((r) => r.atRisk?.pendingChanges.mrrChangeCents ?? 0)).toBe(
      1667 - 2000,
    );
  });

  it("counts a subscriber who left as nothing kept, gross and net", () => {
    // Whatever else the database holds: each one keeps at most what they
    // pay at the end, so gross never exceeds net.
    const { retention: seen } = afterAll_.mayJune;
    expect(seen).not.toBeNull();
    expect(seen?.gross ?? 0).toBeLessThanOrEqual((seen?.net ?? 0) + 1e-9);
    if (beforeAll_.mayJune.retention !== null) {
      return;
    }
    // May 1: A, C, D on Plus, B on Max. Jun 30: B is gone.
    const start = 2 * 2000 + 1667 + 20_000;
    const kept = 2 * 2000 + 1667;
    const retention = afterAll_.mayJune.retention;
    expect(retention?.net).toBeCloseTo(kept / start);
    expect(retention?.gross).toBeCloseTo(kept / start);
  });

  it("keeps the revenue of the first subscribers in the window", () => {
    // Nothing else in the database pays in this window: D was the first
    // (from October) and pays the same now.
    if (before.retention !== null) {
      return;
    }
    expect(after.retention).toEqual({
      since: "2030-10-01",
      net: 1,
      gross: 1,
    });
  });
});

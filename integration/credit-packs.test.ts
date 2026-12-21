import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingEvent, creditPackOrder } from "@/db/schema/billing";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { databaseNow, settleUserAllowances } from "@/lib/billing/allowance";
import { getBackend } from "@/lib/billing/backend";
import { BillingRefusal } from "@/lib/billing/errors";
import { processDueEvents } from "@/lib/billing/events";
import { RENEWAL_GRACE_MS } from "@/lib/billing/limits";
import { startCheckout } from "@/lib/billing/manage";
import {
  mockDisputePack,
  mockPayPackCheckout,
  mockRefundPack,
  mockSettlePackRefunds,
  resetBillingMock,
} from "@/lib/billing/mock-backend";
import {
  deliverMockWebhook,
  payMockCheckout,
  refundMockPack,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";
import { CREDIT_PACKS } from "@/lib/billing/packs";
import {
  canBuyPacks,
  checkDuePackOrders,
  confirmPackCheckout,
  startPackCheckout,
  sweepPackRefunds,
  syncPackCheckout,
} from "@/lib/billing/packs-store";
import { addMonths } from "@/lib/billing/state";
import { applySnapshot } from "@/lib/billing/sync";
import { readCreditBalance } from "@/lib/credits/balance";
import { getUserPlan } from "@/lib/credits/user-plan";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * Credit packs against the real database, with the mock provider: sold to
 * subscribers only, granted once from what the provider says (however
 * often and from wherever it is asked), taken back by a refund, never
 * expired, and spent after the month's plan credits.
 */

const C = MICRO_CREDITS_PER_CREDIT;
const userIds: string[] = [];

async function account(label: string) {
  const email = uniqueEmail(label);
  const [row] = await db
    .insert(user)
    .values({ name: label, email, emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return { id: row.id, email };
}

const checkoutOf = (url: string) =>
  new URL(url, "http://localhost").searchParams.get("checkout") as string;

/** A Plus subscriber, through the real checkout. */
async function subscriber(label: string) {
  const who = await account(label);
  await payMockCheckout(
    who.id,
    checkoutOf(await startCheckout(who, { plan: "plus", interval: "month" })),
  );
  return who;
}

async function ledger(userId: string): Promise<[string, number][]> {
  const rows = await db
    .select({ kind: creditGrant.kind, amount: creditGrant.amountMicros })
    .from(creditGrant)
    .where(eq(creditGrant.userId, userId))
    .orderBy(asc(creditGrant.id));
  return rows.map((row) => [row.kind, row.amount / C]);
}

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

async function order(checkoutId: string) {
  const [row] = await db
    .select()
    .from(creditPackOrder)
    .where(eq(creditPackOrder.checkoutId, checkoutId));
  return row;
}

beforeEach(() => {
  resetBillingMock();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await db.execute(sql`delete from billing_event where source = 'mock'`);
  await closeDb();
});

describe("buying a pack", () => {
  it("adds its credits once, on return, however often it is heard of", async () => {
    const who = await subscriber("pack-buy");
    expect(await canBuyPacks(who.id)).toBe(true);
    expect((await getUserPlan(who.id, { isAdmin: false })).offer).toBe(
      "buy-credits",
    );

    const url = await startPackCheckout(who, "credits-1000");
    expect(url).toMatch(/^\/settings\/billing\/mock-checkout\?checkout=/);
    const checkoutId = checkoutOf(url);
    expect(await order(checkoutId)).toMatchObject({
      userId: who.id,
      pack: "credits-1000",
      status: "pending",
    });

    // Not paid: nothing yet.
    expect(await confirmPackCheckout(who.id, checkoutId)).toEqual({
      state: "pending",
    });

    // Someone else can neither pay nor confirm it.
    const stranger = await subscriber("pack-stranger");
    expect(await payMockCheckout(stranger.id, checkoutId)).toBeNull();

    const back = await payMockCheckout(who.id, checkoutId);
    expect(back).toContain("/settings/billing?purchase=credits&checkout_id=");
    expect(await confirmPackCheckout(who.id, checkoutId)).toEqual({
      state: "added",
      credits: 1000,
    });
    expect(await confirmPackCheckout(stranger.id, checkoutId)).toEqual({
      state: "pending",
    });
    // Asked again from every side: still one grant.
    await syncPackCheckout(checkoutId);
    await sweepPackRefunds();
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
    ]);
    expect(await ledger(stranger.id)).toEqual([["subscription", 2000]]);
    expect(await order(checkoutId)).toMatchObject({
      status: "paid",
      nextCheckAt: null,
    });
    expect(await payMockCheckout(who.id, checkoutId)).toBeNull();
  });

  it("is refused to anyone whose plan is not paid", async () => {
    const free = await account("pack-free");
    expect(await canBuyPacks(free.id)).toBe(false);
    await expect(startPackCheckout(free, "credits-1000")).rejects.toMatchObject(
      { code: "noSubscription" },
    );

    const late = await subscriber("pack-late");
    await stepMockSubscription(late.id, "fail-payment");
    expect(await canBuyPacks(late.id)).toBe(false);
    expect((await getUserPlan(late.id, { isAdmin: false })).offer).toBeNull();
    await expect(
      startPackCheckout(late, "credits-1000"),
    ).rejects.toBeInstanceOf(BillingRefusal);
    await expect(startPackCheckout(late, "credits-1000")).rejects.toMatchObject(
      { code: "paymentFailed" },
    );
    expect(await ledger(free.id)).toEqual([]);
  });

  it("is never offered to an admin, who is never limited", async () => {
    const who = await subscriber("pack-admin");
    expect((await getUserPlan(who.id, { isAdmin: true })).offer).toBeNull();
  });
});

describe("a refund of a pack", () => {
  it("takes its credits back once, even when they were spent", async () => {
    const who = await subscriber("pack-refund");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-5000"));
    await payMockCheckout(who.id, checkoutId);
    await spend(who.id, 6000);

    expect(await refundMockPack(who.id)).toBe(true);
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 5000],
      ["credit_pack_refund", -5000],
    ]);
    // The debt stays: the balance is what the ledger says.
    expect((await readCreditBalance(who.id)).remainingMicros).toBe(-4000 * C);

    // Heard of again, from anywhere: nothing more.
    await syncPackCheckout(checkoutId);
    await sweepPackRefunds();
    expect(await refundMockPack(who.id)).toBe(false);
    expect((await ledger(who.id)).length).toBe(3);
  });

  it("is found by the daily sweep when its webhook never came", async () => {
    const who = await subscriber("pack-refund-lost");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await payMockCheckout(who.id, checkoutId);
    // Refunded at the provider; the webhook is lost.
    expect(mockRefundPack(checkoutId)).not.toBeNull();
    expect(await sweepPackRefunds()).toBeGreaterThanOrEqual(1);
    expect((await ledger(who.id)).at(-1)).toEqual([
      "credit_pack_refund",
      -1000,
    ]);
  });
});

describe("the scheduler's watch over open checkouts", () => {
  async function due(checkoutId: string, createdAgoMs = 0) {
    await db
      .update(creditPackOrder)
      .set({
        nextCheckAt: sql`now() - interval '1 second'`,
        createdAt: sql`now() - make_interval(secs => ${createdAgoMs / 1000})`,
      })
      .where(eq(creditPackOrder.checkoutId, checkoutId));
  }

  it("grants a payment whose webhook and buyer never came back", async () => {
    const who = await subscriber("pack-lost");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    // Paid at the provider; no webhook, no return.
    expect(mockPayPackCheckout(checkoutId)).not.toBeNull();
    expect(await ledger(who.id)).toEqual([["subscription", 2000]]);

    await due(checkoutId);
    await checkDuePackOrders();
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
    ]);
  });

  it("asks again later about one not paid, and gives up after a day", async () => {
    const who = await subscriber("pack-open");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await due(checkoutId);
    await checkDuePackOrders();
    const asked = await order(checkoutId);
    expect(asked).toMatchObject({ status: "pending", checks: 1 });
    expect(asked?.nextCheckAt?.getTime()).toBeGreaterThan(
      (await databaseNow(db)).getTime(),
    );

    await due(checkoutId, 25 * 60 * 60 * 1000);
    await checkDuePackOrders();
    expect(await order(checkoutId)).toMatchObject({
      status: "abandoned",
      nextCheckAt: null,
    });
    // Paid after all, and heard of: still granted.
    mockPayPackCheckout(checkoutId);
    await syncPackCheckout(checkoutId);
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack", 1000]);
  });
});

describe("a pack's credits in the month", () => {
  const START = new Date("2031-03-10T08:00:00.000Z");
  const END = addMonths(START, 1);

  async function monthWithPack(label: string) {
    const who = await account(label);
    const subscriptionId = `sub_pack_${randomUUID()}`;
    await applySnapshot(
      {
        id: subscriptionId,
        status: "active",
        productId: "mock_prod_plus-monthly",
        externalId: "plus-monthly",
        customerId: `cust_${who.id}`,
        userId: who.id,
        currentPeriodStart: START,
        currentPeriodEnd: END,
        canceledAt: null,
        lastTransaction: { id: "tran_x", status: "paid", periodStart: START },
      },
      await databaseNow(db),
      START,
    );
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await payMockCheckout(who.id, checkoutId);
    return who;
  }

  const afterTheMonth = new Date(END.getTime() + RENEWAL_GRACE_MS + 1000);

  it("are spent after the plan's, and never expire", async () => {
    const light = await monthWithPack("pack-light");
    await spend(light.id, 500);
    await settleUserAllowances(light.id, afterTheMonth);
    expect(await ledger(light.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
      ["subscription_expiry", -1500],
    ]);
    expect((await readCreditBalance(light.id)).remainingMicros).toBe(1000 * C);

    const heavy = await monthWithPack("pack-heavy");
    await spend(heavy.id, 2500);
    await settleUserAllowances(heavy.id, afterTheMonth);
    // The plan's 2,000 were used up first: nothing to expire, 500 of the
    // pack left.
    expect(await ledger(heavy.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
    ]);
    expect((await readCreditBalance(heavy.id)).remainingMicros).toBe(500 * C);
  });
});

describe("the database itself refuses", () => {
  it("a second grant for one order, and pack credits with the wrong sign", async () => {
    const who = await subscriber("pack-db");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await payMockCheckout(who.id, checkoutId);
    const row = await order(checkoutId);
    if (!row) {
      throw new Error("no order");
    }
    const grant = (amountMicros: number, kind = "credit_pack" as const) =>
      db.insert(creditGrant).values({
        userId: who.id,
        kind,
        amountMicros,
        packOrderId: row.id,
      });
    await expect(grant(1000 * C)).rejects.toThrow();
    await expect(grant(5 * C, "credit_pack_refund" as never)).rejects.toThrow();
    await expect(
      db
        .insert(creditGrant)
        .values({ userId: who.id, kind: "credit_pack", amountMicros: C }),
    ).rejects.toThrow();
  });

  it("keeps nothing of a deleted account's packs but the anonymous sale", async () => {
    const who = await subscriber("pack-delete");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await payMockCheckout(who.id, checkoutId);
    const archived = await db.transaction(async (tx) => {
      await tx.delete(user).where(eq(user.id, who.id));
      // The revenue figures keep the sale at its list price (a trigger on
      // `user`), stamped with the deletion's time; test accounts are not
      // history, so it goes again.
      const result = await tx.execute<Record<string, unknown>>(sql`
        select p.cents, p.orders from revenue_archive_pack p
        join revenue_archive_account a on a.id = p.account_id
        where a.deleted_at = now()`);
      await tx.execute(
        sql`delete from revenue_archive_account where deleted_at = now()`,
      );
      return result.rows;
    });
    expect(archived.map((row) => [Number(row.cents), row.orders])).toEqual([
      [CREDIT_PACKS["credits-1000"].priceCents, 1],
    ]);
    expect(await order(checkoutId)).toBeUndefined();
    expect(await ledger(who.id)).toEqual([]);
  });
});

async function paidPack(
  label: string,
  pack: "credits-1000" | "credits-5000" = "credits-1000",
) {
  const who = await subscriber(label);
  const checkoutId = checkoutOf(await startPackCheckout(who, pack));
  await payMockCheckout(who.id, checkoutId);
  return { who, checkoutId };
}

async function eventsOf(checkoutId: string) {
  return db
    .select()
    .from(billingEvent)
    .where(eq(billingEvent.checkoutId, checkoutId))
    .orderBy(asc(billingEvent.receivedAt));
}

describe("refunds, more ways", () => {
  it("takes a partial refund's share, then the rest, never more", async () => {
    const { who, checkoutId } = await paidPack("pack-partial");
    const partial = mockRefundPack(checkoutId, { cents: 250 });
    await deliverMockWebhook(partial?.type ?? "", partial?.object);
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack_refund", -250]);

    const rest = mockRefundPack(checkoutId);
    await deliverMockWebhook(rest?.type ?? "", rest?.object);
    await sweepPackRefunds();
    expect((await ledger(who.id)).slice(1)).toEqual([
      ["credit_pack", 1000],
      ["credit_pack_refund", -250],
      ["credit_pack_refund", -750],
    ]);
  });

  it("asks again about a refund webhook that came before the payment showed it", async () => {
    const { who, checkoutId } = await paidPack("pack-lag");
    const event = mockRefundPack(checkoutId, { lagging: true });
    await deliverMockWebhook(event?.type ?? "", event?.object);
    // Nothing taken yet, and the event is kept to be tried again.
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack", 1000]);
    const kept = (await eventsOf(checkoutId)).at(-1);
    expect(kept).toMatchObject({ type: "refund.created", status: "pending" });

    mockSettlePackRefunds(checkoutId);
    await db
      .update(billingEvent)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(billingEvent.id, kept?.id ?? ""));
    await processDueEvents();
    expect((await ledger(who.id)).at(-1)).toEqual([
      "credit_pack_refund",
      -1000,
    ]);
  });

  it("logs a disputed pack for a person, and changes nothing by itself", async () => {
    const { who, checkoutId } = await paidPack("pack-dispute");
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const event = mockDisputePack(checkoutId);
    await deliverMockWebhook(event?.type ?? "", event?.object);
    expect(errors.mock.calls.flat().join(" ")).toContain("was disputed");
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack", 1000]);
  });

  it("says nothing on a return URL opened again after a refund", async () => {
    const { who, checkoutId } = await paidPack("pack-return-again");
    expect(await confirmPackCheckout(who.id, checkoutId)).toMatchObject({
      state: "added",
    });
    await refundMockPack(who.id);
    expect(await confirmPackCheckout(who.id, checkoutId)).toEqual({
      state: "done",
    });
  });
});

describe("a refund in a later month than the spending", () => {
  const A = new Date("2032-05-10T08:00:00.000Z");
  const B = addMonths(A, 1);
  const C2 = addMonths(A, 2);
  const grace = RENEWAL_GRACE_MS + 1000;

  it("does not charge the spent pack credits twice", async () => {
    const who = await account("pack-cross-month");
    const subscriptionId = `sub_cross_${randomUUID()}`;
    const period = (start: Date, end: Date) => ({
      id: subscriptionId,
      status: "active",
      productId: "mock_prod_plus-monthly",
      externalId: "plus-monthly",
      customerId: `cust_${who.id}`,
      userId: who.id,
      currentPeriodStart: start,
      currentPeriodEnd: end,
      canceledAt: null,
      lastTransaction: {
        id: `tran_${start.getTime()}`,
        status: "paid",
        periodStart: start,
      },
    });
    await applySnapshot(period(A, B), await databaseNow(db), A);
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await payMockCheckout(who.id, checkoutId);
    // Month A: 2,000 of the plan and 600 of the pack used.
    await spend(who.id, 2600);
    // Month B begins; the pack is refunded in it; B's 1,400 spendable used.
    await applySnapshot(period(B, C2), await databaseNow(db), B);
    const event = mockRefundPack(checkoutId);
    await deliverMockWebhook(event?.type ?? "", event?.object);
    await spend(who.id, 1400);
    await settleUserAllowances(who.id, new Date(C2.getTime() + grace));

    // Nothing is left of B to expire: the refund took the rest.
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
      ["subscription", 2000],
      ["credit_pack_refund", -1000],
    ]);
    expect((await readCreditBalance(who.id)).remainingMicros).toBe(0);
  });
});

describe("what the provider's answer cannot settle", () => {
  it("asks again, rather than giving up, about a paid checkout sent without its product", async () => {
    const who = await subscriber("pack-bare");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    mockPayPackCheckout(checkoutId);
    const backend = getBackend();
    const real = backend.getCheckout.bind(backend);
    vi.spyOn(backend, "getCheckout").mockImplementation(async (id) => {
      const checkout = await real(id);
      return checkout && { ...checkout, productExternalId: null };
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await db
      .update(creditPackOrder)
      .set({ nextCheckAt: sql`now() - interval '1 second'` })
      .where(eq(creditPackOrder.checkoutId, checkoutId));
    await checkDuePackOrders();
    expect(await order(checkoutId)).toMatchObject({
      status: "pending",
      checks: 1,
    });
    expect(await ledger(who.id)).toEqual([["subscription", 2000]]);

    vi.restoreAllMocks();
    await syncPackCheckout(checkoutId);
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack", 1000]);
  });

  it("grants every unit bought, once, however many ask at the same time", async () => {
    const who = await subscriber("pack-units");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    mockPayPackCheckout(checkoutId, { units: 3 });
    await Promise.all(
      Array.from({ length: 5 }, () => syncPackCheckout(checkoutId)),
    );
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 3000],
    ]);
    // The list price of all three ($10 each), for the revenue figures.
    expect((await order(checkoutId))?.priceCents).toBe(3000);
  });

  it("grants a paid checkout we lost the row of, to the user our checkout named", async () => {
    const who = await subscriber("pack-rowless");
    const checkoutId = checkoutOf(await startPackCheckout(who, "credits-1000"));
    await db
      .delete(creditPackOrder)
      .where(eq(creditPackOrder.checkoutId, checkoutId));
    await payMockCheckout(who.id, checkoutId);
    expect(await order(checkoutId)).toMatchObject({
      userId: who.id,
      status: "paid",
    });
    expect((await ledger(who.id)).at(-1)).toEqual(["credit_pack", 1000]);
  });

  it("watches only a user's newest few open checkouts", async () => {
    const who = await subscriber("pack-many");
    for (let index = 0; index < 5; index += 1) {
      await startPackCheckout(who, "credits-1000");
    }
    const rows = await db
      .select({ nextCheckAt: creditPackOrder.nextCheckAt })
      .from(creditPackOrder)
      .where(eq(creditPackOrder.userId, who.id));
    expect(rows).toHaveLength(5);
    expect(rows.filter((row) => row.nextCheckAt !== null)).toHaveLength(3);
  });
});

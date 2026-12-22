import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting, userBan } from "@/db/schema/admin";
import { authEvent, user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { referral, referralInvite } from "@/db/schema/referral";
import { paidCentsOf } from "@/lib/admin/revenue";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { databaseNow } from "@/lib/billing/allowance";
import { changePlan, startCheckout } from "@/lib/billing/manage";
import {
  getMockBackend,
  mockFailNext,
  resetBillingMock,
} from "@/lib/billing/mock-backend";
import {
  deliverMockWebhook,
  payMockCheckout,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";
import { externalIdOf, type PlanChoice } from "@/lib/billing/plans";
import { addMonths, type SubscriptionSnapshot } from "@/lib/billing/state";
import { applySnapshot, syncSubscription } from "@/lib/billing/sync";
import { readCreditBalance } from "@/lib/credits/balance";
import {
  payApprovedReferral,
  referralPaymentReturned,
  settleDueReferrals,
} from "@/lib/referrals/due";
import { inviteByEmail } from "@/lib/referrals/invites";
import {
  canClaimReferral,
  claimReferral,
  getReferralCode,
  listReferrals,
  pendingInviteeReward,
  recordReferral,
} from "@/lib/referrals/store";
import {
  clearRateLimits,
  countEmails,
  deleteUsersAndCalls,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/*
 * What a referral pays, against the real ledger: once, for a real first
 * payment, to the invited person at once and to the inviter after the
 * hold; and what a returned payment takes back.
 */

const C = MICRO_CREDITS_PER_CREDIT;
const PLUS: PlanChoice = { plan: "plus", interval: "month" };
const userIds: string[] = [];

type Person = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
};

async function seedUser(label: string, name = "Sara Khan"): Promise<Person> {
  const email = uniqueEmail(`reward-${label}`);
  const [row] = await db
    .insert(user)
    .values({ name, email, emailVerified: true })
    .returning({ id: user.id });
  const id = row?.id ?? "";
  userIds.push(id);
  return { id, email, name, emailVerified: true };
}

/** An inviter and someone who joined through them. */
async function pair(label: string) {
  const inviter = await seedUser(`${label}-inviter`);
  const invitee = await seedUser(`${label}-invitee`, "Omar Ali");
  await recordReferral(
    invitee,
    new Headers({ cookie: `app.invite=${await getReferralCode(inviter.id)}` }),
  );
  return { inviter, invitee };
}

function snapshot(
  userId: string,
  overrides: Partial<SubscriptionSnapshot> = {},
): SubscriptionSnapshot {
  const start = new Date(Date.now() - 60_000);
  return {
    id: `sub_ref_${randomUUID()}`,
    status: "active",
    productId: `mock_prod_${externalIdOf(PLUS)}`,
    externalId: externalIdOf(PLUS),
    customerId: `cust_test_${userId}`,
    userId,
    currentPeriodStart: start,
    currentPeriodEnd: addMonths(start, 1),
    canceledAt: null,
    lastTransaction: { id: "tran", status: "paid", periodStart: start },
    ...overrides,
  };
}

const apply = async (snap: SubscriptionSnapshot) =>
  applySnapshot(snap, await databaseNow(db));

async function rowOf(inviteeId: string) {
  const [row] = await db
    .select()
    .from(referral)
    .where(eq(referral.inviteeId, inviteeId));
  return row;
}

/** Pay for a plan at the mock provider, as its checkout page does. */
async function subscribe(who: Person, choice: PlanChoice = PLUS) {
  const url = await startCheckout(who, choice);
  const checkoutId =
    new URL(url, "http://localhost").searchParams.get("checkout") ?? "";
  await payMockCheckout(who.id, checkoutId);
}

const step = (who: Person, name: "renew" | "refund" | "dispute") =>
  stepMockSubscription(who.id, name);

/** The provider refunds or disputes one payment, whichever is the latest. */
async function returnPayment(
  type: "refund.created" | "dispute.created",
  inviteeId: string,
  paymentId: string,
  { deliver = true } = {},
) {
  if (type === "refund.created") {
    await getMockBackend().refund(paymentId);
  }
  if (deliver) {
    const [sub] = await db
      .select({ id: billingSubscription.subscriptionId })
      .from(billingSubscription)
      .where(eq(billingSubscription.userId, inviteeId));
    await deliverMockWebhook(type, {
      id: `obj_${randomUUID()}`,
      object: type.split(".")[0],
      transaction: { id: paymentId, subscription: sub?.id },
    });
  }
}

const paymentOf = async (inviteeId: string) =>
  (await rowOf(inviteeId))?.paymentId ?? "";

/** The hold is over. */
async function holdOver(inviteeId: string) {
  await db
    .update(referral)
    .set({ dueAt: sql`now() - interval '1 minute'` })
    .where(eq(referral.inviteeId, inviteeId));
  await settleDueReferrals();
}

/** The user's referral credits in order, in whole credits. */
async function rewards(userId: string) {
  const rows = await db
    .select({ kind: creditGrant.kind, amount: creditGrant.amountMicros })
    .from(creditGrant)
    .where(eq(creditGrant.userId, userId))
    .orderBy(asc(creditGrant.id));
  return rows
    .filter((row) => row.kind.startsWith("referral"))
    .map((row) => row.amount / C);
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

const remaining = async (userId: string) =>
  (await readCreditBalance(userId)).remainingMicros / C;

async function setTerms(values: Partial<typeof appSetting.$inferInsert>) {
  await db
    .insert(appSetting)
    .values({ id: true, ...values })
    .onConflictDoUpdate({ target: appSetting.id, set: values });
}

beforeAll(() => setTerms({ referralsEnabled: true }));
beforeEach(async () => {
  resetBillingMock();
  await clearRateLimits();
});

afterAll(async () => {
  await setTerms({
    referralsEnabled: true,
    referrerRewardMicros: null,
    inviteeRewardMicros: null,
    referralHoldDays: null,
    referralMonthlyCap: null,
  });
  await db.delete(referral).where(inArray(referral.referrerId, userIds));
  await deleteUsersAndCalls(userIds);
  await clearRateLimits();
  await closeDb();
});

it("pays the invited person at once and the inviter after the hold, each once", async () => {
  const { inviter, invitee } = await pair("happy");
  expect(await pendingInviteeReward(invitee.id)).toBe(500 * C);
  await subscribe(invitee);
  const [sub] = await db
    .select({ id: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .where(eq(billingSubscription.userId, invitee.id));
  await Promise.all([1, 2, 3].map(() => syncSubscription(sub?.id ?? "")));
  expect(await rewards(invitee.id)).toEqual([500]);
  expect(await remaining(invitee.id)).toBe(2500);
  expect(await rewards(inviter.id)).toEqual([]);
  const held = await rowOf(invitee.id);
  expect(held?.status).toBe("held");
  const wait =
    (held?.dueAt?.getTime() ?? 0) - (held?.convertedAt?.getTime() ?? 0);
  expect(wait).toBe(7 * 24 * 60 * 60 * 1000);
  // Not before its time.
  await settleDueReferrals();
  expect(await rewards(inviter.id)).toEqual([]);

  await holdOver(invitee.id);
  await holdOver(invitee.id);
  expect(await rewards(inviter.id)).toEqual([500]);
  expect((await rowOf(invitee.id))?.status).toBe("rewarded");
  const mail = await waitForEmail(inviter.email, /You got 500 credits/);
  expect(mail.text).toContain("Omar subscribed");
  expect(mail.text).not.toContain(invitee.email);
  // A renewal is not a second first payment.
  await step(invitee, "renew");
  expect(await rewards(invitee.id)).toEqual([500]);
});

it.each([
  ["a trial", { status: "trialing" }],
  ["nothing paid", { lastTransaction: null }],
  ["a payment that failed", { status: "past_due" }],
] as const)("does not pay for %s", async (_label, overrides) => {
  const { invitee } = await pair("unpaid");
  await apply(snapshot(invitee.id, overrides));
  expect((await rowOf(invitee.id))?.status).toBe("joined");
  expect(await rewards(invitee.id)).toEqual([]);
});

it("pays nobody when the payment is returned within the hold", async () => {
  const { inviter, invitee } = await pair("refund");
  await subscribe(invitee);
  await step(invitee, "refund");
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "refunded",
  });
  expect(await rewards(invitee.id)).toEqual([500, -500]);
  await holdOver(invitee.id);
  expect(await rewards(inviter.id)).toEqual([]);
});

it("tells an admin why an approval did not pay", async () => {
  const { invitee } = await pair("approve-refunded");
  await subscribe(invitee);
  await returnPayment(
    "refund.created",
    invitee.id,
    await paymentOf(invitee.id),
    { deliver: false },
  );
  const id = (await rowOf(invitee.id))?.id ?? "";
  expect(await payApprovedReferral(id, async () => undefined)).toBe("refunded");
});

it("finds a refund nobody told us about before it pays", async () => {
  const { inviter, invitee } = await pair("lost-webhook");
  await subscribe(invitee);
  await step(invitee, "renew");
  await returnPayment(
    "refund.created",
    invitee.id,
    await paymentOf(invitee.id),
    {
      deliver: false,
    },
  );
  await holdOver(invitee.id);
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "refunded",
  });
  expect(await rewards(inviter.id)).toEqual([]);
});

it("takes back only what is left when the first payment is returned after a renewal", async () => {
  const { inviter, invitee } = await pair("late-refund");
  await subscribe(invitee);
  const first = await paymentOf(invitee.id);
  await holdOver(invitee.id);
  await step(invitee, "renew");
  await spend(inviter.id, 350);
  await returnPayment("refund.created", invitee.id, first);
  await returnPayment("refund.created", invitee.id, first);
  expect(await rewards(inviter.id)).toEqual([500, -150]);
  expect(await remaining(inviter.id)).toBe(0);
  expect(await rewards(invitee.id)).toEqual([500, -500]);
});

it("does not mind a later payment being returned or disputed", async () => {
  const { inviter, invitee } = await pair("later-payment");
  await subscribe(invitee);
  await holdOver(invitee.id);
  await step(invitee, "renew");
  await step(invitee, "refund");
  await step(invitee, "dispute");
  expect(await rewards(inviter.id)).toEqual([500]);
  expect(await rewards(invitee.id)).toEqual([500]);
});

it("follows an upgrade to yearly, whose first payment the provider returns", async () => {
  const { inviter, invitee } = await pair("yearly");
  await subscribe(invitee);
  const monthly = await paymentOf(invitee.id);
  await changePlan(invitee.id, { plan: "plus", interval: "year" });
  const yearly = await paymentOf(invitee.id);
  expect(yearly).not.toBe(monthly);
  // Part of the upgrade, not a refund.
  await returnPayment("refund.created", invitee.id, monthly);
  expect((await rowOf(invitee.id))?.status).toBe("held");
  await returnPayment("refund.created", invitee.id, yearly);
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "refunded",
  });
  await holdOver(invitee.id);
  expect(await rewards(inviter.id)).toEqual([]);
  expect(await rewards(invitee.id)).toEqual([500, -500]);
});

it("undoes a dispute of the first payment, whenever it comes", async () => {
  for (const ended of [false, true]) {
    const { inviter, invitee } = await pair(`dispute-${ended}`);
    // Plan credits go first: the reward is untouched by them.
    await subscribe(inviter);
    await subscribe(invitee);
    const first = await paymentOf(invitee.id);
    await holdOver(invitee.id);
    await spend(inviter.id, 700);
    if (ended) {
      const [sub] = await db
        .select({ id: billingSubscription.subscriptionId })
        .from(billingSubscription)
        .where(eq(billingSubscription.userId, invitee.id));
      await getMockBackend().cancel(sub?.id ?? "", "now");
      await syncSubscription(sub?.id ?? "");
      expect((await rowOf(invitee.id))?.status).toBe("rewarded");
    }
    await returnPayment("dispute.created", invitee.id, first);
    expect(await rowOf(invitee.id)).toMatchObject({
      status: "void",
      voidReason: "disputed",
    });
    expect(await rewards(inviter.id)).toEqual([500, -500]);
    expect(await remaining(inviter.id)).toBe(1300);
    expect(await rewards(invitee.id)).toEqual([500, -500]);
  }
});

it("does not take an ordinary cancellation for a payment returned", async () => {
  const { invitee } = await pair("cancelled");
  const start = addMonths(new Date(), -1);
  const snap = snapshot(invitee.id, {
    currentPeriodStart: start,
    currentPeriodEnd: new Date(Date.now() - 1000),
    lastTransaction: { id: "tran", status: "paid", periodStart: start },
  });
  await applySnapshot(
    snap,
    await databaseNow(db),
    new Date(start.getTime() + 1000),
  );
  await db
    .update(referral)
    .set({ status: "review", dueAt: null })
    .where(eq(referral.inviteeId, invitee.id));
  await apply({ ...snap, status: "canceled" });
  expect((await rowOf(invitee.id))?.status).toBe("review");
  expect(await rewards(invitee.id)).toEqual([500]);

  const early = await pair("ended-early");
  await subscribe(early.invitee);
  const [sub] = await db
    .select({ id: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .where(eq(billingSubscription.userId, early.invitee.id));
  await getMockBackend().cancel(sub?.id ?? "", "now");
  await syncSubscription(sub?.id ?? "");
  expect(await rowOf(early.invitee.id)).toMatchObject({
    status: "void",
    voidReason: "ended",
  });
});

it("pays nobody on a guess while the provider is down", async () => {
  const [one, two] = [await pair("down-1"), await pair("down-2")];
  await subscribe(one.invitee);
  await subscribe(two.invitee);
  await db
    .update(referral)
    .set({ dueAt: sql`now() - interval '1 minute'` })
    .where(inArray(referral.inviteeId, [one.invitee.id, two.invitee.id]));
  mockFailNext(new Error("provider down"));
  expect(await settleDueReferrals()).toBe(0);
  mockFailNext(null);
  const states = await Promise.all(
    [one, two].map(async ({ invitee }) => rowOf(invitee.id)),
  );
  expect(states.map((row) => row?.status)).toEqual(["held", "held"]);
  // One was asked about and put off; the other was left for the next pass.
  const later = states.filter((row) => (row?.dueAt ?? 0) > new Date());
  expect(later).toHaveLength(1);
  await holdOver(one.invitee.id);
  await holdOver(two.invitee.id);
  expect(await rewards(one.inviter.id)).toEqual([500]);
  expect(await rewards(two.inviter.id)).toEqual([500]);
});

it("asks an admin about a payment the provider does not know", async () => {
  const { inviter, invitee } = await pair("unknown");
  await apply(snapshot(invitee.id));
  await holdOver(invitee.id);
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "review",
    flags: ["payment-unknown"],
  });
  expect(await rewards(inviter.id)).toEqual([]);
});

it("does not count a plan nothing was paid for", async () => {
  const { invitee } = await pair("free-plan");
  const snap = snapshot(invitee.id);
  await apply({
    ...snap,
    lastTransaction: {
      id: "tran",
      status: "paid",
      periodStart: snap.currentPeriodStart,
      amountPaidCents: 0,
    },
  });
  expect((await rowOf(invitee.id))?.status).toBe("joined");
});

it("does not deadlock with the inviter deleting their account", async () => {
  const { inviter, invitee } = await pair("race");
  await subscribe(invitee);
  await db
    .update(referral)
    .set({ dueAt: sql`now() - interval '1 minute'` })
    .where(eq(referral.inviteeId, invitee.id));
  let settling: Promise<number> | undefined;
  // The deletion has the inviter's row; settling comes to wait for it, and
  // must not hold the referral the deletion is about to clear.
  await db.transaction(async (tx) => {
    await tx.select().from(user).where(eq(user.id, inviter.id)).for("update");
    settling = settleDueReferrals();
    await new Promise((resolve) => setTimeout(resolve, 700));
    await tx.delete(user).where(eq(user.id, inviter.id));
  });
  await settling;
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "deleted",
  });
  expect(await rewards(invitee.id)).toEqual([500]);
});

const subOf = async (inviteeId: string) => {
  const [sub] = await db
    .select()
    .from(billingSubscription)
    .where(eq(billingSubscription.userId, inviteeId));
  if (!sub) {
    throw new Error("no subscription");
  }
  return sub;
};

it.each(["paid", "refunded"])(
  "waits for the payment of a new term, the old one still shown as %s",
  async (shown) => {
    const { inviter, invitee } = await pair(`behind-${shown}`);
    await subscribe(invitee);
    const monthly = await paymentOf(invitee.id);
    const sub = await subOf(invitee.id);
    // The provider shows the yearly period before its payment.
    const start = new Date(sub.currentPeriodStart.getTime() + 60_000);
    await apply(
      snapshot(invitee.id, {
        id: sub.subscriptionId,
        externalId: externalIdOf({ plan: "plus", interval: "year" }),
        currentPeriodStart: start,
        currentPeriodEnd: addMonths(start, 12),
        lastTransaction: {
          id: monthly,
          status: shown,
          periodStart: sub.currentPeriodStart,
        },
      }),
    );
    await getMockBackend().refund(monthly);
    await expect(
      referralPaymentReturned(sub.subscriptionId, monthly),
    ).rejects.toThrow(/new payment/);
    expect(await rowOf(invitee.id)).toMatchObject({
      status: "held",
      paymentId: monthly,
    });

    // It appears: the retried event finds the referral moved on.
    await getMockBackend().changeProduct(
      sub.subscriptionId,
      `mock_prod_${externalIdOf({ plan: "plus", interval: "year" })}`,
      "charge",
    );
    await syncSubscription(sub.subscriptionId);
    expect(await paymentOf(invitee.id)).not.toBe(monthly);
    await referralPaymentReturned(sub.subscriptionId, monthly);
    await holdOver(invitee.id);
    expect(await rewards(inviter.id)).toEqual([500]);
    expect(await rewards(invitee.id)).toEqual([500]);
  },
);

it("undoes a new term's payment first seen already returned", async () => {
  const { inviter, invitee } = await pair("seen-returned");
  await subscribe(invitee);
  await holdOver(invitee.id);
  const sub = await subOf(invitee.id);
  const start = new Date(sub.currentPeriodStart.getTime() + 60_000);
  await apply(
    snapshot(invitee.id, {
      id: sub.subscriptionId,
      externalId: externalIdOf({ plan: "plus", interval: "year" }),
      currentPeriodStart: start,
      currentPeriodEnd: addMonths(start, 12),
      lastTransaction: {
        id: "tran_yearly",
        status: "refunded",
        periodStart: start,
      },
    }),
  );
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "refunded",
  });
  expect(await rewards(inviter.id)).toEqual([500, -500]);
});

it("does not mind an upgrade's charge in the same month being returned", async () => {
  const { inviter, invitee } = await pair("upgrade-charge");
  await subscribe(invitee);
  const first = await paymentOf(invitee.id);
  await changePlan(invitee.id, { plan: "pro", interval: "month" });
  expect(await paymentOf(invitee.id)).toBe(first);
  await step(invitee, "refund");
  expect((await rowOf(invitee.id))?.status).toBe("held");
  await holdOver(invitee.id);
  expect(await rewards(inviter.id)).toEqual([500]);
});

it("stands on the first month when the term changes at its end", async () => {
  const { invitee } = await pair("scheduled-change");
  const end = new Date(Date.now() + 20 * 60_000);
  const start = addMonths(end, -1);
  const snap = snapshot(invitee.id, {
    currentPeriodStart: start,
    currentPeriodEnd: end,
    lastTransaction: { id: "tran_first", status: "paid", periodStart: start },
  });
  await apply(snap);
  const next = new Date();
  const yearly = {
    ...snap,
    externalId: externalIdOf({ plan: "plus", interval: "year" }),
    currentPeriodStart: next,
    currentPeriodEnd: addMonths(next, 12),
    lastTransaction: { id: "tran_next", status: "paid", periodStart: next },
  };
  await apply(yearly);
  await apply({
    ...yearly,
    lastTransaction: { ...yearly.lastTransaction, status: "refunded" },
  });
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "held",
    paymentId: "tran_first",
  });
});

it("undoes a dispute whose first try failed halfway", async () => {
  const { inviter, invitee } = await pair("dispute-retry");
  await subscribe(invitee);
  const first = await paymentOf(invitee.id);
  await holdOver(invitee.id);
  const { subscriptionId } = await subOf(invitee.id);
  // Cancelled and synced, then the process died.
  await getMockBackend().cancel(subscriptionId, "now");
  await syncSubscription(subscriptionId);
  expect(await rewards(inviter.id)).toEqual([500]);
  await returnPayment("dispute.created", invitee.id, first);
  expect(await rewards(inviter.id)).toEqual([500, -500]);
});

it("counts only the time served as revenue", async () => {
  const { invitee } = await pair("revenue");
  await subscribe(invitee);
  const sub = await subOf(invitee.id);
  const cents = () =>
    paidCentsOf(
      sql`user_id = ${invitee.id}`,
      sub.currentPeriodStart,
      sub.currentPeriodEnd,
    );
  expect(await cents()).toBe(2000);
  await step(invitee, "refund");
  expect(await cents()).toBeLessThan(5);
});

it("keeps the terms of the day someone joined", async () => {
  const { inviter, invitee } = await pair("terms");
  await setTerms({ referrerRewardMicros: 0, inviteeRewardMicros: 50 * C });
  try {
    await subscribe(invitee);
    await holdOver(invitee.id);
    expect(await rewards(inviter.id)).toEqual([500]);
    const after = await pair("terms-after");
    await subscribe(after.invitee);
    await holdOver(after.invitee.id);
    expect(await rewards(after.invitee.id)).toEqual([50]);
    expect(await rewards(after.inviter.id)).toEqual([]);
  } finally {
    await setTerms({ referrerRewardMicros: null, inviteeRewardMicros: null });
  }
});

it("still pays people who joined before referrals were switched off", async () => {
  const { inviter, invitee } = await pair("off");
  await setTerms({ referralsEnabled: false });
  try {
    await subscribe(invitee);
    await holdOver(invitee.id);
  } finally {
    await setTerms({ referralsEnabled: true });
  }
  expect(await rewards(inviter.id)).toEqual([500]);
});

it("asks an admin when both sides look like one person", async () => {
  const { inviter, invitee } = await pair("network");
  await db.insert(authEvent).values([
    { type: "sign_in", userId: inviter.id, ipAddress: "2001:db8:1:2::10" },
    { type: "sign_up", userId: invitee.id, ipAddress: "2001:db8:1:2:9::1" },
  ]);
  await subscribe(invitee);
  await holdOver(invitee.id);
  const row = await rowOf(invitee.id);
  expect(row).toMatchObject({ status: "review", flags: ["same-network"] });
  expect(await rewards(inviter.id)).toEqual([]);
  // The inviter only sees that it is pending.
  expect((await listReferrals(inviter.id))[0]).toMatchObject({
    name: "Omar",
    state: "pending",
    dueAt: null,
  });
  const approve = () =>
    payApprovedReferral(row?.id ?? "", async () => undefined);
  expect(await approve()).toBe("rewarded");
  expect(await approve()).toBe("gone");
  expect(await rewards(inviter.id)).toEqual([500]);
});

it("does not mistake neighbours for one person", async () => {
  const { inviter, invitee } = await pair("neighbours");
  await db.insert(authEvent).values([
    { type: "sign_in", userId: inviter.id, ipAddress: "198.51.100.7" },
    { type: "sign_up", userId: invitee.id, ipAddress: "198.51.100.8" },
    { type: "sign_in", userId: invitee.id, ipAddress: null },
  ]);
  await subscribe(invitee);
  await holdOver(invitee.id);
  expect((await rowOf(invitee.id))?.status).toBe("rewarded");
});

it("stops paying one inviter by itself past the cap", async () => {
  const inviter = await seedUser("cap-inviter");
  const headers = new Headers({
    cookie: `app.invite=${await getReferralCode(inviter.id)}`,
  });
  await setTerms({ referralMonthlyCap: 2 });
  try {
    const people = await Promise.all(
      [1, 2, 3].map((index) => seedUser(`cap-${index}`)),
    );
    for (const person of people) {
      await recordReferral(person, headers);
      await subscribe(person);
    }
    await db
      .update(referral)
      .set({ dueAt: sql`now() - interval '1 minute'` })
      .where(eq(referral.referrerId, inviter.id));
    await Promise.all([settleDueReferrals(), settleDueReferrals()]);
  } finally {
    await setTerms({ referralMonthlyCap: null });
  }
  expect(await rewards(inviter.id)).toEqual([500, 500]);
  const states = (await listReferrals(inviter.id)).map((row) => row.state);
  expect(states.sort()).toEqual(["pending", "rewarded", "rewarded"]);
});

it("asks about a suspended account, and pays nothing for one that is gone", async () => {
  const banned = await pair("banned");
  await subscribe(banned.invitee);
  await db
    .insert(userBan)
    .values({ userId: banned.inviter.id, reason: "test" });
  await holdOver(banned.invitee.id);
  const waiting = await rowOf(banned.invitee.id);
  expect(waiting).toMatchObject({ status: "review", flags: ["suspended"] });
  const approve = () =>
    payApprovedReferral(waiting?.id ?? "", async () => undefined);
  expect(await approve()).toBe("suspended");
  expect(await rewards(banned.inviter.id)).toEqual([]);
  // Lifted: an admin can still pay it.
  await db.delete(userBan).where(eq(userBan.userId, banned.inviter.id));
  expect(await approve()).toBe("rewarded");
  // Not the invited person's doing: they keep what they paid for.
  expect(await rewards(banned.invitee.id)).toEqual([500]);

  const gone = await pair("gone");
  await subscribe(gone.invitee);
  const id = (await rowOf(gone.invitee.id))?.id ?? "";
  await deleteUsersAndCalls([gone.invitee.id]);
  await db
    .update(referral)
    .set({ dueAt: sql`now() - interval '1 minute'` })
    .where(eq(referral.id, id));
  await settleDueReferrals();
  expect(await rewards(gone.inviter.id)).toEqual([]);
  expect(await listReferrals(gone.inviter.id)).toMatchObject([
    { name: null, email: null, state: "none" },
  ]);
});

it("invites by email without saying who has an account", async () => {
  const inviter = await seedUser("mail-inviter");
  const member = await seedUser("mail-member");
  const fresh = uniqueEmail("reward-mail-fresh");
  await inviteByEmail(inviter, fresh, "en");
  await inviteByEmail(inviter, fresh.replace("@", "+again@"), "en");
  await inviteByEmail(inviter, member.email, "en");
  const mail = await waitForEmail(fresh, /^Sara invited you/);
  // The first name only: the rest could carry a message.
  expect(mail.text).not.toContain("Khan");
  expect(mail.text).toContain(`/i/${await getReferralCode(inviter.id)}`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await countEmails(member.email)).toBe(0);
  const list = await listReferrals(inviter.id);
  expect(list.map((row) => [row.email, row.state]).sort()).toEqual(
    [
      [fresh, "invited"],
      [member.email, "invited"],
    ].sort(),
  );
  await expect(
    inviteByEmail(inviter, inviter.email.replace("@", "+me@"), "en"),
  ).rejects.toMatchObject({ status: 400 });

  // Once they join, one row moves on; there are not two.
  const [joined] = await db
    .insert(user)
    .values({ name: "New Person", email: fresh, emailVerified: true })
    .returning({ id: user.id });
  userIds.push(joined?.id ?? "");
  await recordReferral(
    { id: joined?.id ?? "", email: fresh, emailVerified: true },
    new Headers({ cookie: `app.invite=${await getReferralCode(inviter.id)}` }),
  );
  const after = await listReferrals(inviter.id);
  expect(after.filter((row) => row.state === "joined")).toMatchObject([
    { name: "New" },
  ]);
  expect(after).toHaveLength(2);
  expect(
    await db
      .select()
      .from(referralInvite)
      .where(eq(referralInvite.userId, inviter.id)),
  ).toHaveLength(2);
});

it("takes a code after signing up, from a new account and an older inviter only", async () => {
  const older = await seedUser("claim-older");
  const newer = await seedUser("claim-newer");
  const headers = new Headers();
  const olderCode = await getReferralCode(older.id);
  const newerCode = await getReferralCode(newer.id);
  expect(await claimReferral(older, newerCode, headers)).toBe(false);
  expect(await claimReferral(newer, newerCode, headers)).toBe(false);
  expect(await claimReferral(newer, "22222222", headers)).toBe(false);
  expect(await claimReferral(newer, olderCode, headers)).toBe(true);
  expect(await claimReferral(newer, olderCode, headers)).toBe(false);
  expect((await rowOf(newer.id))?.referrerId).toBe(older.id);

  const late = await seedUser("claim-late");
  await db
    .update(user)
    .set({ createdAt: sql`now() - interval '8 days'` })
    .where(eq(user.id, late.id));
  expect(await canClaimReferral(late.id)).toBe(false);
  const subscribed = await seedUser("claim-subscribed");
  await subscribe(subscribed);
  expect(await canClaimReferral(subscribed.id)).toBe(false);
});

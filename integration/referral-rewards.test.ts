import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting, userBan } from "@/db/schema/admin";
import { authEvent, user } from "@/db/schema/auth";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { referral, referralInvite } from "@/db/schema/referral";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { databaseNow } from "@/lib/billing/allowance";
import { resetBillingMock } from "@/lib/billing/mock-backend";
import { externalIdOf, type PlanChoice } from "@/lib/billing/plans";
import { addMonths, type SubscriptionSnapshot } from "@/lib/billing/state";
import { applySnapshot } from "@/lib/billing/sync";
import { readCreditBalance } from "@/lib/credits/balance";
import {
  payApprovedReferral,
  settleDueReferrals,
  voidReferralOf,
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

type Person = { id: string; email: string; name: string };

async function seedUser(label: string, name = "Sara Khan"): Promise<Person> {
  const email = uniqueEmail(`reward-${label}`);
  const [row] = await db
    .insert(user)
    .values({ name, email, emailVerified: true })
    .returning({ id: user.id });
  const id = row?.id ?? "";
  userIds.push(id);
  return { id, email, name };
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

const refunded = (snap: SubscriptionSnapshot): SubscriptionSnapshot => ({
  ...snap,
  status: "canceled",
  lastTransaction: {
    id: "tran",
    status: "refunded",
    periodStart: snap.currentPeriodStart,
  },
});

async function rowOf(inviteeId: string) {
  const [row] = await db
    .select()
    .from(referral)
    .where(eq(referral.inviteeId, inviteeId));
  return row;
}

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
  const snap = snapshot(invitee.id);
  await Promise.all([apply(snap), apply(snap)]);
  await apply(snap);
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
  const next = snap.currentPeriodEnd;
  await apply({
    ...snap,
    currentPeriodStart: next,
    currentPeriodEnd: addMonths(next, 1),
    lastTransaction: { id: "tran2", status: "paid", periodStart: next },
  });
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
  const snap = snapshot(invitee.id);
  await apply(snap);
  await spend(invitee.id, 200);
  await apply(refunded(snap));
  expect(await rowOf(invitee.id)).toMatchObject({
    status: "void",
    voidReason: "refunded",
  });
  // The month's credits are gone, so 300 or fewer were left to take back.
  expect((await rewards(invitee.id))[0]).toBe(500);
  expect(await remaining(invitee.id)).toBeGreaterThanOrEqual(0);
  await holdOver(invitee.id);
  expect(await rewards(inviter.id)).toEqual([]);
});

it("takes back only what is left once both were paid", async () => {
  const { inviter, invitee } = await pair("late-refund");
  const snap = snapshot(invitee.id);
  await apply(snap);
  await holdOver(invitee.id);
  await spend(inviter.id, 350);
  await apply(refunded(snap));
  await apply(refunded(snap));
  expect(await rewards(inviter.id)).toEqual([500, -150]);
  expect(await remaining(inviter.id)).toBe(0);
});

it("leaves an inviter's plan credits alone when taking a reward back", async () => {
  const { inviter, invitee } = await pair("plan");
  await apply(snapshot(inviter.id));
  const snap = snapshot(invitee.id);
  await apply(snap);
  await holdOver(invitee.id);
  // Plan credits go first: the reward is untouched.
  await spend(inviter.id, 700);
  await voidReferralOf(invitee.id, "disputed");
  expect(await rewards(inviter.id)).toEqual([500, -500]);
  expect(await remaining(inviter.id)).toBe(1300);
});

it("keeps the terms of the day someone joined", async () => {
  const { inviter, invitee } = await pair("terms");
  await setTerms({ referrerRewardMicros: 0, inviteeRewardMicros: 50 * C });
  try {
    await apply(snapshot(invitee.id));
    await holdOver(invitee.id);
    expect(await rewards(inviter.id)).toEqual([500]);
    const after = await pair("terms-after");
    await apply(snapshot(after.invitee.id));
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
    await apply(snapshot(invitee.id));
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
  await apply(snapshot(invitee.id, { customerId: "cust_shared" }));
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
  expect(await payApprovedReferral(row?.id ?? "")).toBe("rewarded");
  expect(await payApprovedReferral(row?.id ?? "")).toBe("gone");
  expect(await rewards(inviter.id)).toEqual([500]);
});

it("does not mistake neighbours for one person", async () => {
  const { inviter, invitee } = await pair("neighbours");
  await db.insert(authEvent).values([
    { type: "sign_in", userId: inviter.id, ipAddress: "198.51.100.7" },
    { type: "sign_up", userId: invitee.id, ipAddress: "198.51.100.8" },
    { type: "sign_in", userId: invitee.id, ipAddress: null },
  ]);
  await apply(snapshot(invitee.id));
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
      await apply(snapshot(person.id));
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

it("pays nothing to a suspended inviter, or for an account that is gone", async () => {
  const banned = await pair("banned");
  await apply(snapshot(banned.invitee.id));
  await db
    .insert(userBan)
    .values({ userId: banned.inviter.id, reason: "test" });
  await holdOver(banned.invitee.id);
  expect(await rowOf(banned.invitee.id)).toMatchObject({
    status: "void",
    voidReason: "suspended",
  });

  const gone = await pair("gone");
  await apply(snapshot(gone.invitee.id));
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
  const mail = await waitForEmail(fresh, /Sara Khan invited you/);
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
    { id: joined?.id ?? "", email: fresh },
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
  await apply(snapshot(subscribed.id));
  expect(await canClaimReferral(subscribed.id)).toBe(false);
});

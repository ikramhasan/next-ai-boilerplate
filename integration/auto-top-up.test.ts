import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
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
import { userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import {
  autoTopUp,
  autoTopUpCharge,
  billingEvent,
  billingSubscription,
  creditPackOrder,
} from "@/db/schema/billing";
import { toolCharge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import type { AutoTopUpChoice } from "@/lib/billing/auto-top-up";
import { leaveAddress } from "@/lib/billing/auto-top-up-state";
import {
  followOpenCharges,
  getAutoTopUpView,
  runAutoTopUps,
  sendDueNotices,
  setAutoTopUp,
  topUpIfLow,
  turnOffAutoTopUp,
} from "@/lib/billing/auto-top-up-store";
import { getBackend } from "@/lib/billing/backend";
import * as config from "@/lib/billing/config";
import {
  cancelPlan,
  endSubscriptionForDeletedAccount,
  resumePlan,
  startCheckout,
} from "@/lib/billing/manage";
import {
  type MockCardBehaviour,
  mockCalls,
  mockCheckoutOfCharge,
  mockDisputePack,
  mockPayPackCheckout,
  mockRefundPack,
  mockSavedCard,
  mockSettleSavedCard,
  mockTax,
  resetBillingMock,
} from "@/lib/billing/mock-backend";
import {
  deliverMockWebhook,
  payMockCheckout,
  stepMockSubscription,
} from "@/lib/billing/mock-controls";
import { startPackCheckout, syncPackCheckout } from "@/lib/billing/packs-store";
import { mailer } from "@/lib/email/transport";
import {
  countEmails,
  deleteUsersAndCalls,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));
// Real, and open to a spy: one test switches the feature off.
vi.mock("@/lib/billing/config", { spy: true });

/*
 * Auto top-up against the real database, with the mock provider: turned on
 * by a checkout that saves the card, one purchase at a time however many
 * ask, never past the month's limit, and stopped by every kind of failure.
 */

const C = MICRO_CREDITS_PER_CREDIT;
const userIds: string[] = [];
const CHOICE: AutoTopUpChoice = {
  pack: "credits-1000",
  threshold: 250,
  monthlyLimitCents: 5000,
};

interface Account {
  id: string;
  email: string;
}

async function account(label: string): Promise<Account> {
  const email = uniqueEmail(label);
  const [row] = await db
    .insert(user)
    .values({ name: label, email, emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  // Their sign-up credits, had: every balance below is the plan's and packs'.
  await db
    .insert(creditGrant)
    .values({ userId: row.id, kind: "signup", amountMicros: 0 });
  return { id: row.id, email };
}

const checkoutOf = (url: string) =>
  new URL(url, "http://localhost").searchParams.get("checkout") as string;

async function subscriber(label: string): Promise<Account> {
  const who = await account(label);
  await payMockCheckout(
    who.id,
    checkoutOf(await startCheckout(who, { plan: "plus", interval: "month" })),
  );
  return who;
}

/** On, through the checkout: 2,000 of the plan and the first 1,000. */
async function turnedOn(
  label: string,
  choice: AutoTopUpChoice = CHOICE,
): Promise<Account> {
  const who = await subscriber(label);
  const result = await setAutoTopUp(who, choice);
  if (!("url" in result)) {
    throw new Error("no checkout");
  }
  await payMockCheckout(who.id, checkoutOf(result.url));
  return who;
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

async function ledger(userId: string): Promise<[string, number][]> {
  const rows = await db
    .select({ kind: creditGrant.kind, amount: creditGrant.amountMicros })
    .from(creditGrant)
    .where(eq(creditGrant.userId, userId))
    .orderBy(asc(creditGrant.id));
  return rows
    .filter((row) => row.kind !== "signup")
    .map((row) => [row.kind, row.amount / C]);
}

const packs = async (userId: string) =>
  (await ledger(userId)).filter(([kind]) => kind === "credit_pack").length;

async function setting(userId: string) {
  const [row] = await db
    .select()
    .from(autoTopUp)
    .where(eq(autoTopUp.userId, userId));
  if (!row) {
    throw new Error("no auto top-up");
  }
  return row;
}

const charges = (userId: string) =>
  db
    .select()
    .from(autoTopUpCharge)
    .where(eq(autoTopUpCharge.userId, userId))
    .orderBy(asc(autoTopUpCharge.id));

async function card(userId: string, behaviour: MockCardBehaviour) {
  expect(
    mockSavedCard((await setting(userId)).customerId ?? "", behaviour),
  ).toBe(true);
}

/** Time passes: the user's open purchase is due to be asked about. */
async function due(userId: string, agoHours = 0) {
  await db
    .update(autoTopUpCharge)
    .set({
      nextCheckAt: sql`now() - interval '1 second'`,
      createdAt: sql`now() - make_interval(hours => ${agoHours})`,
    })
    .where(
      sql`${autoTopUpCharge.userId} = ${userId} and ${autoTopUpCharge.status} = 'open'`,
    );
}

const noHold = (userId: string) =>
  db
    .update(autoTopUp)
    .set({ holdUntil: null })
    .where(eq(autoTopUp.userId, userId));

const sent = () => mockCalls().filter((call) => call.startsWith("charge:"));

beforeEach(async () => {
  resetBillingMock();
  // The scheduler's pass looks at everyone: the users of earlier tests,
  // whose cards the mock has just forgotten, are done.
  if (userIds.length > 0) {
    await db
      .delete(autoTopUpCharge)
      .where(inArray(autoTopUpCharge.userId, userIds));
    await db.delete(autoTopUp).where(inArray(autoTopUp.userId, userIds));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(config.autoTopUpEnabled).mockReset();
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await db.execute(sql`delete from billing_event where source = 'mock'`);
  await closeDb();
});

describe("turning it on", () => {
  it("takes a checkout that saves the card, and is off until it is paid", async () => {
    const who = await subscriber("topup-on");
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      choice: null,
    });
    const result = await setAutoTopUp(who, CHOICE);
    const checkoutId = checkoutOf("url" in result ? result.url : "");
    await spend(who.id, 1900);
    await topUpIfLow(who.id);
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: false });
    expect(sent()).toEqual([]);

    await payMockCheckout(who.id, checkoutId);
    expect(await getAutoTopUpView(who.id)).toEqual({
      on: true,
      choice: CHOICE,
      hasCard: true,
      offReason: null,
      waiting: null,
      canChange: true,
    });
    // The first pack was bought by hand: not one of the automatic ones.
    expect(await packs(who.id)).toBe(1);
    expect(await charges(who.id)).toEqual([]);
  });

  it("is refused without a paid plan, and for settings nobody offers", async () => {
    const free = await account("topup-free");
    await expect(setAutoTopUp(free, CHOICE)).rejects.toMatchObject({
      code: "noSubscription",
    });
    const who = await subscriber("topup-odd");
    await expect(
      setAutoTopUp(who, { ...CHOICE, monthlyLimitCents: 1000 }),
    ).rejects.toMatchObject({ code: "autoTopUpUnavailable" });
    await expect(
      setAutoTopUp(who, { ...CHOICE, threshold: 2500 }),
    ).rejects.toMatchObject({ code: "autoTopUpUnavailable" });
  });

  it("is never turned on by an ordinary pack", async () => {
    const who = await subscriber("topup-plain");
    await payMockCheckout(
      who.id,
      checkoutOf(await startPackCheckout(who, "credits-1000")),
    );
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: false });
    expect(sent()).toEqual([]);
  });

  it("needs no second checkout once a card is saved, and can be changed", async () => {
    const who = await turnedOn("topup-again");
    await turnOffAutoTopUp(who.id);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      hasCard: true,
      offReason: "user",
    });
    expect(
      await setAutoTopUp(who, { ...CHOICE, monthlyLimitCents: 10_000 }),
    ).toEqual({ on: true });
    expect(await setting(who.id)).toMatchObject({
      enabled: true,
      monthlyLimitCents: 10_000,
      noticeDueAt: null,
    });
  });
});

describe("buying", () => {
  it("buys one pack below the level, says so by email, and stops there", async () => {
    const who = await turnedOn("topup-buy");
    await spend(who.id, 2700);
    await topUpIfLow(who.id);
    // 300 left: not below 250.
    expect(sent()).toEqual([]);

    await spend(who.id, 100);
    await topUpIfLow(who.id);
    expect(await ledger(who.id)).toEqual([
      ["subscription", 2000],
      ["credit_pack", 1000],
      ["credit_pack", 1000],
    ]);
    expect(await charges(who.id)).toMatchObject([
      { status: "paid", paidCents: 1000, sends: 1, nextCheckAt: null },
    ]);
    const mail = await waitForEmail(who.email, /1,000 credits added/);
    expect(mail).toBeTruthy();
    await topUpIfLow(who.id);
    expect(sent()).toHaveLength(1);
    expect((await charges(who.id))[0]?.noticeDueAt).toBeNull();
    expect(await countEmails(who.email, /credits added/)).toBe(1);
  });

  it("buys once however many ask at the same moment", async () => {
    const who = await turnedOn("topup-race");
    await spend(who.id, 2900);
    await Promise.all([
      ...Array.from({ length: 12 }, () => topUpIfLow(who.id)),
      runAutoTopUps(),
      runAutoTopUps(),
    ]);
    expect(await packs(who.id)).toBe(2);
    expect(sent()).toHaveLength(1);
    expect(await charges(who.id)).toHaveLength(1);
  });

  it("grants once when the webhook comes before our own answer is read", async () => {
    const who = await turnedOn("topup-webhook-first");
    await spend(who.id, 2900);
    await card(who.id, "answer-lost");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await topUpIfLow(who.id);
    expect(await packs(who.id)).toBe(1);
    const { customerId } = await setting(who.id);
    // Names no user of ours: known by the purchase we asked for.
    await deliverMockWebhook(
      "checkout.completed",
      mockCheckoutOfCharge(customerId ?? ""),
    );
    expect(await packs(who.id)).toBe(2);
    expect(await charges(who.id)).toMatchObject([{ status: "paid" }]);
    await due(who.id);
    await followOpenCharges();
    expect(await packs(who.id)).toBe(2);
    expect(sent()).toHaveLength(1);
  });

  it("is found by the scheduler without anyone asking", async () => {
    const who = await turnedOn("topup-scheduler");
    await spend(who.id, 2900);
    await runAutoTopUps();
    expect(await packs(who.id)).toBe(2);
  });
});

describe("the monthly limit", () => {
  const TWO = { ...CHOICE, monthlyLimitCents: 2000 };

  it("holds however the balance falls, and however many ask", async () => {
    const who = await turnedOn("topup-limit", TWO);
    for (let round = 0; round < 4; round += 1) {
      await spend(who.id, 3000);
      await Promise.all(Array.from({ length: 5 }, () => topUpIfLow(who.id)));
      await noHold(who.id);
    }
    expect(await packs(who.id)).toBe(1 + 2);
    expect(sent()).toHaveLength(2);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: true,
      waiting: "limit",
    });

    // The purchases were last month's: a new month has its own limit.
    await db
      .update(autoTopUpCharge)
      .set({
        settledAt: sql`(date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') - interval '1 second'`,
      })
      .where(eq(autoTopUpCharge.userId, who.id));
    await noHold(who.id);
    await topUpIfLow(who.id);
    expect(sent()).toHaveLength(3);
  });

  it("counts the tax: what leaves the card is what is limited", async () => {
    mockTax(25);
    const who = await turnedOn("topup-tax", TWO);
    for (let round = 0; round < 3; round += 1) {
      await spend(who.id, 3000);
      await topUpIfLow(who.id);
      await noHold(who.id);
    }
    // $12.50 each: a second one would make $25.
    expect(await charges(who.id)).toMatchObject([{ paidCents: 1250 }]);
  });

  it("counts a purchase whose fate is unknown", async () => {
    const who = await turnedOn("topup-limit-unknown", TWO);
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    await db
      .update(autoTopUpCharge)
      .set({ status: "unknown", paidCents: null, expectedCents: 1500 })
      .where(eq(autoTopUpCharge.userId, who.id));
    await spend(who.id, 1000);
    await topUpIfLow(who.id);
    expect(sent()).toHaveLength(1);
  });
});

describe("a charge that timed out", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("is found out with the same key, and nothing else is bought meanwhile", async () => {
    const who = await turnedOn("topup-lost");
    await spend(who.id, 2900);
    await card(who.id, "answer-lost");
    await topUpIfLow(who.id);
    await topUpIfLow(who.id);
    await runAutoTopUps();
    expect(sent()).toHaveLength(1);
    expect(await charges(who.id)).toMatchObject([
      { status: "open", chargeId: null },
    ]);

    await due(who.id);
    await followOpenCharges();
    const keys = new Set(sent());
    expect(sent()).toHaveLength(2);
    expect(keys.size).toBe(1);
    expect(await packs(who.id)).toBe(2);
    expect(await charges(who.id)).toMatchObject([{ status: "paid", sends: 2 }]);
  });

  it("is not sent again once the user turned it off, nor after a day", async () => {
    const who = await turnedOn("topup-lost-off");
    await spend(who.id, 2900);
    await card(who.id, "request-lost");
    await topUpIfLow(who.id);
    await turnOffAutoTopUp(who.id);
    await card(who.id, "pays");
    await due(who.id);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
    expect(await packs(who.id)).toBe(1);

    // A day on, it is given up as unknown, never sent with an old key.
    await setAutoTopUp(who, CHOICE);
    await due(who.id, 24);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
    expect(await charges(who.id)).toMatchObject([{ status: "unknown" }]);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      offReason: "unknown",
    });
  });

  it("stays open when a later try is turned away: that says nothing of the first", async () => {
    const who = await turnedOn("topup-lost-403");
    await spend(who.id, 2900);
    await card(who.id, "answer-lost");
    await topUpIfLow(who.id);
    await card(who.id, "store-off");
    await due(who.id);
    await followOpenCharges();
    expect(await charges(who.id)).toMatchObject([{ status: "open" }]);
    await card(who.id, "pays");
    await due(who.id);
    await followOpenCharges();
    expect(await packs(who.id)).toBe(2);
  });
});

describe("a charge we were told the wrong thing about", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("is found by its payment after the user turned it off, without charging again", async () => {
    const who = await turnedOn("topup-lost-paid-off");
    await spend(who.id, 2900);
    // Charged; the answer and the webhook are both lost.
    await card(who.id, "answer-lost");
    await topUpIfLow(who.id);
    await turnOffAutoTopUp(who.id);
    await due(who.id);
    await followOpenCharges();
    expect(await packs(who.id)).toBe(2);
    expect(await charges(who.id)).toMatchObject([
      { status: "paid", paidCents: 1000 },
    ]);
    expect(new Set(sent()).size).toBe(1);
  });

  it("is not taken as charged from a payment that may be the user's own checkout", async () => {
    const who = await turnedOn("topup-lost-checkout");
    await spend(who.id, 2900);
    await card(who.id, "request-lost");
    await topUpIfLow(who.id);
    const again = await setAutoTopUp(who, CHOICE, { newCard: true });
    await turnOffAutoTopUp(who.id);
    // Paid at the provider, not heard of here yet.
    mockPayPackCheckout(checkoutOf("url" in again ? again.url : ""));
    await due(who.id);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
  });

  it("nor from one paid at a checkout given up on long ago", async () => {
    const who = await turnedOn("topup-lost-abandoned");
    await spend(who.id, 2900);
    const again = await setAutoTopUp(who, CHOICE, { newCard: true });
    const checkoutId = checkoutOf("url" in again ? again.url : "");
    await card(who.id, "request-lost");
    await topUpIfLow(who.id);
    await turnOffAutoTopUp(who.id);
    await db
      .update(creditPackOrder)
      .set({ status: "abandoned", nextCheckAt: null })
      .where(eq(creditPackOrder.checkoutId, checkoutId));
    mockPayPackCheckout(checkoutId);
    await due(who.id);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
    // What was found on the way is granted.
    expect(await packs(who.id)).toBe(2);
  });

  it("nor from someone else's, once the address and its customer moved on", async () => {
    const who = await turnedOn("topup-lost-moved");
    await spend(who.id, 2900);
    await card(who.id, "request-lost");
    await topUpIfLow(who.id);
    await db.transaction((tx) => leaveAddress(tx, who.id));
    const other = await subscriber("topup-lost-newcomer");
    await db
      .update(user)
      .set({ email: uniqueEmail("topup-gone") })
      .where(eq(user.id, who.id));
    await db
      .update(user)
      .set({ email: who.email })
      .where(eq(user.id, other.id));
    const theirs = await setAutoTopUp(
      { id: other.id, email: who.email },
      CHOICE,
    );
    mockPayPackCheckout(checkoutOf("url" in theirs ? theirs.url : ""));
    await due(who.id);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
  });

  it("is still found with an unpaid checkout lying about", async () => {
    const who = await turnedOn("topup-lost-unpaid");
    await spend(who.id, 2900);
    await setAutoTopUp(who, CHOICE, { newCard: true });
    await card(who.id, "answer-lost");
    await topUpIfLow(who.id);
    await turnOffAutoTopUp(who.id);
    await due(who.id);
    await followOpenCharges();
    expect(await packs(who.id)).toBe(2);
    expect(new Set(sent()).size).toBe(1);
  });

  it("is not closed by a refusal of the second request", async () => {
    const who = await turnedOn("topup-lost-422");
    await spend(who.id, 2900);
    await card(who.id, "answer-lost");
    await topUpIfLow(who.id);
    await card(who.id, { refuses: "consent_revoked", evenKnownKeys: true });
    await due(who.id);
    await followOpenCharges();
    expect(await charges(who.id)).toMatchObject([{ status: "open" }]);
    const { customerId } = await setting(who.id);
    await deliverMockWebhook(
      "checkout.completed",
      mockCheckoutOfCharge(customerId ?? ""),
    );
    expect(await packs(who.id)).toBe(2);
  });

  it.each(["unknown", "failed"] as const)(
    "still grants a payment heard of after it was closed as %s",
    async (status) => {
      const who = await turnedOn(`topup-late-${status}`);
      await spend(who.id, 2900);
      await card(who.id, "answer-lost");
      await topUpIfLow(who.id);
      await db
        .update(autoTopUpCharge)
        .set({ status, settledAt: sql`now()`, nextCheckAt: null })
        .where(eq(autoTopUpCharge.userId, who.id));
      const { customerId } = await setting(who.id);
      const object = mockCheckoutOfCharge(customerId ?? "");
      await deliverMockWebhook("checkout.completed", object);
      await deliverMockWebhook("checkout.completed", object);
      expect(await packs(who.id)).toBe(2);
      expect(await charges(who.id)).toMatchObject([{ status: "paid" }]);
    },
  );
});

describe("a purchase on a card the user has replaced since", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  /** An open purchase on the old card; then another card is saved. */
  async function replaced(label: string, behaviour: MockCardBehaviour) {
    const who = await turnedOn(label);
    await spend(who.id, 2900);
    await card(who.id, behaviour);
    await topUpIfLow(who.id);
    const again = await setAutoTopUp(who, CHOICE, { newCard: true });
    await payMockCheckout(who.id, checkoutOf("url" in again ? again.url : ""));
    expect(await charges(who.id)).toMatchObject([{ status: "open" }]);
    return who;
  }

  it.each(["declined", "paid"] as const)(
    "leaves the new card alone when the bank says %s",
    async (result) => {
      const who = await replaced(`topup-replaced-${result}`, "waits");
      const { customerId } = await setting(who.id);
      mockSettleSavedCard(customerId ?? "", result);
      await due(who.id);
      await followOpenCharges();
      expect(await setting(who.id)).toMatchObject({
        enabled: true,
        customerId,
        // Never the old card's permission.
        consentId: null,
      });
      await spend(who.id, 2000);
      await topUpIfLow(who.id);
      expect((await charges(who.id)).at(-1)).toMatchObject({ status: "paid" });
      expect(sent()).toHaveLength(2);
    },
  );

  it("does not hold up the new card for a day, nor switch it off", async () => {
    const who = await replaced("topup-replaced-lost", "request-lost");
    await due(who.id);
    await followOpenCharges();
    expect(sent()).toHaveLength(1);
    await due(who.id, 2);
    await followOpenCharges();
    expect(await charges(who.id)).toMatchObject([{ status: "unknown" }]);
    expect(await setting(who.id)).toMatchObject({ enabled: true });
    await spend(who.id, 1000);
    await topUpIfLow(who.id);
    expect((await charges(who.id)).at(-1)).toMatchObject({ status: "paid" });
  });
});

describe("a purchase of a pack the user no longer has set", () => {
  it("does not hold up the new choice for a day, nor switch it off", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const who = await turnedOn("topup-new-pack");
    await spend(who.id, 2900);
    await card(who.id, "request-lost");
    await topUpIfLow(who.id);
    await setAutoTopUp(who, {
      pack: "credits-5000",
      threshold: 250,
      monthlyLimitCents: 20_000,
    });
    await card(who.id, "pays");
    await due(who.id, 2);
    await followOpenCharges();
    expect(await charges(who.id)).toMatchObject([{ status: "unknown" }]);
    expect(await setting(who.id)).toMatchObject({ enabled: true });
    await topUpIfLow(who.id);
    expect((await charges(who.id)).at(-1)).toMatchObject({
      status: "paid",
      pack: "credits-5000",
    });
  });
});

describe("while the feature is switched off for everyone", () => {
  it("finishes what is under way, buys nothing, and can still be turned off", async () => {
    const waiting = await turnedOn("topup-flag");
    await spend(waiting.id, 2900);
    await card(waiting.id, "waits");
    await topUpIfLow(waiting.id);
    const low = await turnedOn("topup-flag-low");
    await spend(low.id, 2900);
    const { customerId } = await setting(waiting.id);
    vi.mocked(config.autoTopUpEnabled).mockReturnValue(false);
    mockSettleSavedCard(customerId ?? "", "paid");
    await due(waiting.id);
    await runAutoTopUps();
    expect(await packs(waiting.id)).toBe(2);
    expect(await packs(low.id)).toBe(1);
    expect(await getAutoTopUpView(low.id)).toMatchObject({
      on: true,
      waiting: "hold",
    });
    await expect(setAutoTopUp(low, CHOICE)).rejects.toMatchObject({
      code: "autoTopUpUnavailable",
    });
    await turnOffAutoTopUp(low.id);
    expect(await getAutoTopUpView(low.id)).toBeNull();
  });
});

describe("an email that could not be sent", () => {
  it("is sent later, once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const who = await turnedOn("topup-mail");
    await spend(who.id, 2900);
    const mail = vi
      .spyOn(mailer, "sendMail")
      .mockRejectedValue(new Error("mail is down"));
    await topUpIfLow(who.id);
    expect((await charges(who.id))[0]?.noticeDueAt).not.toBeNull();
    mail.mockRestore();
    await db
      .update(autoTopUpCharge)
      .set({ noticeDueAt: sql`now()` })
      .where(eq(autoTopUpCharge.userId, who.id));
    await sendDueNotices();
    await sendDueNotices();
    await waitForEmail(who.email, /credits added/);
    expect(await countEmails(who.email, /credits added/)).toBe(1);
  });
});

describe("a card that does not pay", () => {
  it("is asked once: a decline switches it off and says so", async () => {
    const who = await turnedOn("topup-declined");
    await spend(who.id, 2900);
    await card(who.id, "declines");
    await topUpIfLow(who.id);
    await runAutoTopUps();
    expect(sent()).toHaveLength(1);
    expect(await packs(who.id)).toBe(1);
    expect(await charges(who.id)).toMatchObject([
      { status: "failed", failure: "card_declined", paidCents: null },
    ]);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      hasCard: true,
      offReason: "declined",
    });
    await waitForEmail(who.email, /auto top-up is off/);
    // A failed charge takes nothing from the month.
    await card(who.id, "pays");
    await setAutoTopUp(who, { ...CHOICE, monthlyLimitCents: 2000 });
    await topUpIfLow(who.id);
    await vi.waitFor(async () => expect(await packs(who.id)).toBe(2));
  });

  it("needs a new checkout when the permission is gone", async () => {
    const who = await turnedOn("topup-revoked");
    await spend(who.id, 2900);
    await card(who.id, { refuses: "consent_revoked" });
    await topUpIfLow(who.id);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      hasCard: false,
      offReason: "card",
    });
    expect(await setAutoTopUp(who, CHOICE)).toHaveProperty("url");
  });

  it("is left on when the trouble is the store's, and not tried every minute", async () => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const who = await turnedOn("topup-store-off");
    await spend(who.id, 2900);
    await card(who.id, "store-off");
    await topUpIfLow(who.id);
    await topUpIfLow(who.id);
    await runAutoTopUps();
    expect(sent()).toHaveLength(1);
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: true });
    expect(errors.mock.calls.flat().join(" ")).toContain(
      "could not charge a saved card",
    );
  });

  it("waits for the bank to confirm, then grants or switches off", async () => {
    const yes = await turnedOn("topup-confirm");
    await spend(yes.id, 2900);
    await card(yes.id, "waits");
    await topUpIfLow(yes.id);
    await topUpIfLow(yes.id);
    expect(sent()).toHaveLength(1);
    expect(await charges(yes.id)).toMatchObject([
      { status: "open", chargeId: expect.any(String) },
    ]);
    const { customerId } = await setting(yes.id);
    // Confirmed; the webhook is lost.
    mockSettleSavedCard(customerId ?? "", "paid");
    await due(yes.id);
    await followOpenCharges();
    expect(await packs(yes.id)).toBe(2);

    const no = await turnedOn("topup-confirm-no");
    await spend(no.id, 2900);
    await card(no.id, "waits");
    await topUpIfLow(no.id);
    mockSettleSavedCard((await setting(no.id)).customerId ?? "", "declined");
    await due(no.id);
    await followOpenCharges();
    expect(await packs(no.id)).toBe(1);
    expect(await getAutoTopUpView(no.id)).toMatchObject({
      offReason: "declined",
    });
  });
});

describe("what makes it stop", () => {
  it("a period that is over: the renewal's credits may be on their way", async () => {
    const who = await turnedOn("topup-renewal");
    await spend(who.id, 2900);
    await db
      .update(billingSubscription)
      .set({
        currentPeriodStart: sql`now() - interval '1 month'`,
        currentPeriodEnd: sql`now() - interval '1 minute'`,
      })
      .where(eq(billingSubscription.userId, who.id));
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);
    // Past the grace hour too, when the old month's credits have expired.
    await db
      .update(billingSubscription)
      .set({
        currentPeriodStart: sql`now() - interval '1 month'`,
        currentPeriodEnd: sql`now() - interval '3 hours'`,
      })
      .where(eq(billingSubscription.userId, who.id));
    await noHold(who.id);
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: true,
      waiting: "hold",
    });
  });

  it("a plan that ended, and it waits while one is failing or ending", async () => {
    const who = await turnedOn("topup-plan");
    await spend(who.id, 2900);
    await cancelPlan(who.id);
    await topUpIfLow(who.id);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: true,
      waiting: "hold",
    });
    await resumePlan(who.id);
    await stepMockSubscription(who.id, "fail-payment");
    await noHold(who.id);
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);

    // It ends for good.
    await cancelPlan(who.id);
    await noHold(who.id);
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      offReason: "plan",
    });
    expect(await countEmails(who.email, /auto top-up is off/)).toBe(0);
  });

  it("a refunded plan payment: the credits it took back are not bought again", async () => {
    const who = await turnedOn("topup-plan-refund");
    await spend(who.id, 2500);
    await stepMockSubscription(who.id, "refund");
    await spend(who.id, 400);
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);
  });

  it("a refunded pack: the credits taken back are not bought again", async () => {
    const who = await turnedOn("topup-refund");
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    const [bought] = await charges(who.id);
    const event = mockRefundPack(bought?.checkoutId ?? "");
    await deliverMockWebhook(event?.type ?? "", event?.object);
    await topUpIfLow(who.id);
    expect((await ledger(who.id)).at(-1)).toEqual([
      "credit_pack_refund",
      -1000,
    ]);
    expect(sent()).toHaveLength(1);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      offReason: "refunded",
    });
  });

  it("a dispute, also one that names only its payment, and the card is forgotten", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const who = await turnedOn("topup-dispute");
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    const [bought] = await charges(who.id);
    // The payment shows the money as returned, as Creem's sample does.
    mockRefundPack(bought?.checkoutId ?? "");
    const event = mockDisputePack(bought?.checkoutId ?? "");
    const { checkout: _checkout, ...object } = (event?.object ?? {}) as Record<
      string,
      unknown
    >;
    await deliverMockWebhook("dispute.created", object);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      hasCard: false,
      offReason: "disputed",
    });
    const [kept] = await db
      .select()
      .from(billingEvent)
      .where(eq(billingEvent.checkoutId, bought?.checkoutId ?? ""))
      .orderBy(sql`${billingEvent.receivedAt} desc`)
      .limit(1);
    expect(kept).toMatchObject({
      type: "dispute.created",
      status: "processed",
    });
  });

  it("a pack whose price is not the one agreed to", async () => {
    const who = await turnedOn("topup-price");
    await db
      .update(autoTopUp)
      .set({ priceCents: 900 })
      .where(eq(autoTopUp.userId, who.id));
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    expect(sent()).toEqual([]);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      offReason: "price",
    });

    const retired = await turnedOn("topup-retired");
    await db
      .update(autoTopUp)
      .set({ pack: "credits-old" })
      .where(eq(autoTopUp.userId, retired.id));
    await spend(retired.id, 2900);
    await topUpIfLow(retired.id);
    expect(sent()).toEqual([]);
    expect(await getAutoTopUpView(retired.id)).toMatchObject({
      choice: null,
      offReason: "price",
    });
  });

  it("a suspended account, for as long as it is suspended", async () => {
    const who = await turnedOn("topup-banned");
    await spend(who.id, 2900);
    await db.insert(userBan).values({ userId: who.id, reason: "test" });
    await topUpIfLow(who.id);
    await runAutoTopUps();
    expect(sent()).toEqual([]);
    await db.delete(userBan).where(eq(userBan.userId, who.id));
    await noHold(who.id);
    await topUpIfLow(who.id);
    expect(await packs(who.id)).toBe(2);
  });

  it("a deleted account, also with a charge under way", async () => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const who = await turnedOn("topup-deleted");
    await spend(who.id, 2900);
    await card(who.id, "waits");
    await topUpIfLow(who.id);
    const { customerId } = await setting(who.id);
    await endSubscriptionForDeletedAccount(who.id);
    expect(await setting(who.id)).toMatchObject({
      enabled: false,
      customerId: null,
    });
    await db.transaction(async (tx) => {
      await tx.delete(user).where(eq(user.id, who.id));
      await tx.execute(
        sql`delete from revenue_archive_account where deleted_at = now()`,
      );
    });
    const event = mockSettleSavedCard(customerId ?? "", "paid");
    await deliverMockWebhook(event?.type ?? "", event?.object);
    expect(errors.mock.calls.flat().join(" ")).toContain("refund it");
    expect(await charges(who.id)).toEqual([]);
  });
});

describe("whose card it is", () => {
  it("never charges a card someone else saved for the same customer", async () => {
    const first = await turnedOn("topup-first");
    // Their address moves to a new account, which the provider files under
    // the same customer: the card on it is now the second person's.
    const { email } = first;
    await db
      .update(user)
      .set({ email: uniqueEmail("topup-moved") })
      .where(eq(user.id, first.id));
    const second = await subscriber("topup-second");
    await db.update(user).set({ email }).where(eq(user.id, second.id));
    const result = await setAutoTopUp({ id: second.id, email }, CHOICE);
    const checkoutId = checkoutOf("url" in result ? result.url : "");
    await payMockCheckout(second.id, checkoutId);
    expect(await getAutoTopUpView(first.id)).toMatchObject({
      on: false,
      hasCard: false,
      offReason: "card",
    });
    expect(await getAutoTopUpView(second.id)).toMatchObject({ on: true });
    await spend(first.id, 2900);
    await topUpIfLow(first.id);
    expect(sent()).toEqual([]);
  });

  it("detaches the earlier holder also when that payment was refunded at once", async () => {
    const first = await turnedOn("topup-first-refunded");
    await db
      .update(user)
      .set({ email: uniqueEmail("topup-moved-2") })
      .where(eq(user.id, first.id));
    const second = await subscriber("topup-second-refunded");
    await db
      .update(user)
      .set({ email: first.email })
      .where(eq(user.id, second.id));
    const result = await setAutoTopUp(
      { id: second.id, email: first.email },
      CHOICE,
    );
    const checkoutId = checkoutOf("url" in result ? result.url : "");
    mockPayPackCheckout(checkoutId);
    mockRefundPack(checkoutId);
    await syncPackCheckout(checkoutId);
    expect(await getAutoTopUpView(first.id)).toMatchObject({ hasCard: false });
    expect(await getAutoTopUpView(second.id)).toMatchObject({ on: false });
  });

  it("is not turned on by a checkout opened under an address since left", async () => {
    const who = await subscriber("topup-left");
    const result = await setAutoTopUp(who, CHOICE);
    await db.transaction((tx) => leaveAddress(tx, who.id));
    await payMockCheckout(
      who.id,
      checkoutOf("url" in result ? result.url : ""),
    );
    expect(await packs(who.id)).toBe(1);
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: false });
    await expect(
      setAutoTopUp({ id: who.id, email: uniqueEmail("stale") }, CHOICE),
    ).rejects.toMatchObject({ code: "autoTopUpUnavailable" });
  });

  it("detaches the address's new holder when a checkout opened before the move is paid", async () => {
    const mover = await subscriber("topup-mover");
    const opened = await setAutoTopUp(mover, CHOICE);
    await db.transaction((tx) => leaveAddress(tx, mover.id));
    await db
      .update(user)
      .set({ email: uniqueEmail("topup-mover-new") })
      .where(eq(user.id, mover.id));
    const holder = await subscriber("topup-holder");
    await db
      .update(user)
      .set({ email: mover.email })
      .where(eq(user.id, holder.id));
    const theirs = await setAutoTopUp(
      { id: holder.id, email: mover.email },
      CHOICE,
    );
    await payMockCheckout(
      holder.id,
      checkoutOf("url" in theirs ? theirs.url : ""),
    );
    expect(await getAutoTopUpView(holder.id)).toMatchObject({ on: true });

    // The mover's card replaces the holder's at the provider.
    await payMockCheckout(
      mover.id,
      checkoutOf("url" in opened ? opened.url : ""),
    );
    expect(await getAutoTopUpView(holder.id)).toMatchObject({
      on: false,
      hasCard: false,
      offReason: "card",
    });
    expect(await getAutoTopUpView(mover.id)).toMatchObject({ on: false });
    await spend(holder.id, 2900);
    await topUpIfLow(holder.id);
    expect(sent()).toEqual([]);
  });

  it("stays off when it was turned off while the checkout was being paid", async () => {
    const who = await turnedOn("topup-off-meanwhile");
    const again = await setAutoTopUp(who, CHOICE, { newCard: true });
    await turnOffAutoTopUp(who.id);
    await payMockCheckout(who.id, checkoutOf("url" in again ? again.url : ""));
    expect(await packs(who.id)).toBe(2);
    expect(await getAutoTopUpView(who.id)).toMatchObject({
      on: false,
      hasCard: true,
      offReason: "user",
    });
  });

  it("lets a user change the card, also after a decline", async () => {
    const who = await turnedOn("topup-new-card");
    await spend(who.id, 2900);
    await card(who.id, "declines");
    await topUpIfLow(who.id);
    const result = await setAutoTopUp(who, CHOICE, { newCard: true });
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: false });
    await payMockCheckout(
      who.id,
      checkoutOf("url" in result ? result.url : ""),
    );
    expect(await getAutoTopUpView(who.id)).toMatchObject({ on: true });
    await spend(who.id, 1000);
    await topUpIfLow(who.id);
    expect(await packs(who.id)).toBe(3);
  });

  it("sends the permission of the last charge with the next", async () => {
    const who = await turnedOn("topup-consent", {
      ...CHOICE,
      monthlyLimitCents: 10_000,
    });
    const asked = vi.spyOn(getBackend(), "chargeSavedCard");
    await spend(who.id, 2900);
    await topUpIfLow(who.id);
    await spend(who.id, 1000);
    await topUpIfLow(who.id);
    expect(asked.mock.calls.map(([input]) => input.consentId)).toEqual([
      null,
      expect.stringContaining("consent"),
    ]);
  });
});

describe("the database itself refuses", () => {
  it("a second open purchase, and being on without a card", async () => {
    const who = await turnedOn("topup-db");
    await spend(who.id, 2900);
    await card(who.id, "waits");
    await topUpIfLow(who.id);
    const [open] = await charges(who.id);
    if (!open) {
      throw new Error("no purchase");
    }
    const { id: _id, ...copy } = open;
    await expect(db.insert(autoTopUpCharge).values(copy)).rejects.toThrow();
    await expect(
      db
        .update(autoTopUp)
        .set({ customerId: null, cardKey: null })
        .where(eq(autoTopUp.userId, who.id)),
    ).rejects.toThrow();
    const orders = await db
      .select({ auto: creditPackOrder.autoChargeId })
      .from(creditPackOrder)
      .where(eq(creditPackOrder.userId, who.id));
    expect(orders).toEqual([{ auto: null }]);
  });
});

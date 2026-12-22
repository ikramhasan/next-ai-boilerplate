import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run, turnStart } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { readAppSettings } from "@/lib/admin/enforcement";
import { topSpenders } from "@/lib/admin/usage";
import { getTodaySpend, getUsageSummary } from "@/lib/ai/chat/data";
import { mapChatError } from "@/lib/ai/chat/errors";
import type { ChatModelSpec } from "@/lib/ai/chat/model";
import type { ModelFinishPart } from "@/lib/ai/chat/model-types";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import {
  type CallTiming,
  completeModelCall,
  interruptModelCall,
  recordResponseStart,
  refreshRunTotals,
  startModelCall,
} from "@/lib/ai/chat/usage-store";
import {
  DEFAULT_SIGNUP_CREDIT_MICROS,
  MAX_CONCURRENT_RUNS_PER_USER,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { calculateCost, type UsageInput } from "@/lib/ai/pricing/cost";
import { getModelPrice } from "@/lib/ai/pricing/prices";
import type { SessionUser } from "@/lib/auth/session";
import {
  getCreditBalance,
  readCreditBalance,
  SIGNUP_ALREADY_CLAIMED_NOTE,
} from "@/lib/credits/balance";
import {
  chargeMicros,
  estimateStoppedOutputTokens,
  type StoppedOutput,
} from "@/lib/credits/math";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * Credits against the real database, with the usage store's functions
 * called the way the model step calls them: a completed call is charged
 * its cost plus the markup frozen at its start, an unpriced or stopped call
 * is never charged less than what it cost, the ledger survives deleting a
 * chat, the sign-up grant is issued once, and an account without credits
 * gets no new turn and no further model call (admins excepted).
 */

const MODEL = "claude-opus-5-6";
const BASE = "http://localhost:3000";
const userIds: string[] = [];

async function seedUser(
  label: string,
  email = uniqueEmail(label),
): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email, emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

/**
 * One mailbox has one account now; two exist only from before the rule,
 * the older kind of them without a `mailbox` (drizzle/0032).
 */
async function releaseMailbox(userId: string) {
  await db.update(user).set({ mailbox: null }).where(eq(user.id, userId));
}

/** A chat with a recorded run, as `startChatTurn` leaves it. */
async function seedRun(userId: string, { exempt = false } = {}) {
  const chatId = crypto.randomUUID();
  const answerId = crypto.randomUUID();
  const runId = `wrun_test_${crypto.randomUUID()}`;
  await db
    .insert(chat)
    .values({ id: chatId, userId, modelId: MODEL, effort: "medium" });
  await db.insert(message).values({
    id: answerId,
    chatId,
    role: "assistant",
    parts: [],
    status: "streaming",
  });
  await db.insert(run).values({
    id: runId,
    chatId,
    userId,
    assistantMessageId: answerId,
    trigger: "submit",
    requestedModelId: MODEL,
    effort: "medium",
    creditExempt: exempt,
  });
  return { chatId, runId };
}

function spec(
  userId: string,
  purpose: ChatModelSpec["purpose"] = "chat",
): ChatModelSpec {
  return { provider: "mock", modelId: MODEL, userId, purpose };
}

let step = 0;

function startCall(
  runId: string,
  userId: string,
  purpose: ChatModelSpec["purpose"] = "chat",
) {
  step += 1;
  return startModelCall({
    identity: { runId, stepId: `step_${step}`, attempt: 1 },
    spec: spec(userId, purpose),
    startedAt: Date.now(),
  });
}

const timing = (): CallTiming => ({
  startedAt: Date.now() - 1000,
  firstOutputAt: Date.now() - 900,
  finishedAt: Date.now(),
  reasoningMs: [],
});

function finishPart(input: number, output: number): ModelFinishPart {
  return {
    type: "finish",
    finishReason: { unified: "stop", raw: "end_turn" },
    usage: {
      inputTokens: {
        total: input,
        noCache: input,
        cacheRead: 0,
        cacheWrite: 0,
      },
      outputTokens: { total: output, text: output, reasoning: 0 },
      raw: { input_tokens: input, output_tokens: output },
    },
  } as ModelFinishPart;
}

async function costOf(modelId: string, usage: UsageInput) {
  const cost = calculateCost({
    modelId,
    usage,
    price: await getModelPrice(modelId),
  }).cost;
  if (!cost) {
    throw new Error(`${modelId} has no price`);
  }
  return cost;
}

async function callRow(callKey: string) {
  const [row] = await db
    .select()
    .from(modelCall)
    .where(eq(modelCall.callKey, callKey));
  if (!row) {
    throw new Error("no call row");
  }
  return row;
}

/** Set the markup setting for the duration of `body`, then restore it. */
async function withMarkup(markupBps: number, body: () => Promise<void>) {
  const before = (await readAppSettings()).creditMarkupBpsSetting;
  await db
    .insert(appSetting)
    .values({ id: true, creditMarkupBps: markupBps })
    .onConflictDoUpdate({
      target: appSetting.id,
      set: { creditMarkupBps: markupBps },
    });
  try {
    await body();
  } finally {
    await db
      .update(appSetting)
      .set({ creditMarkupBps: before })
      .where(eq(appSetting.id, true));
  }
}

function sessionUser(id: string, isAdmin: boolean): SessionUser {
  return {
    id,
    name: "credits",
    email: `${id}@example.com`,
    image: null,
    emailVerified: true,
    twoFactorEnabled: isAdmin,
    createdAt: new Date(),
    isAdmin,
    adminNeedsTwoFactor: false,
  };
}

function chatRequest(): Request {
  return new Request(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      trigger: "submit-message",
      message: {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: "hello" }],
      },
    }),
  });
}

async function emptyAccount(label: string): Promise<string> {
  const userId = await seedUser(label);
  await db
    .insert(creditGrant)
    .values({ userId, kind: "signup", amountMicros: 0 });
  return userId;
}

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("charging", () => {
  it("charges a completed call its cost plus the markup", async () => {
    const userId = await seedUser("credits-complete");
    const { runId } = await seedRun(userId);
    const { creditMarkupBps } = await readAppSettings();
    const callKey = await startCall(runId, userId);
    const recorded = await completeModelCall({
      callKey,
      finish: finishPart(12_000, 3000),
      servedModelId: MODEL,
      responseId: "msg_1",
      requestId: "req_1",
      timing: timing(),
    });
    const cost = await costOf(MODEL, {
      inputTokens: 12_000,
      inputTokenDetails: { noCacheTokens: 12_000 },
      outputTokens: 3000,
    });
    const row = await callRow(callKey);
    expect(row.costNanoUsd).toBe(cost.total);
    expect(row.creditMarkupBps).toBe(creditMarkupBps);
    expect(row.creditMicros).toBe(chargeMicros(cost.total, creditMarkupBps));
    expect(row.creditMicros).toBeGreaterThan(cost.total / 10);
    expect(row.estimatedCostNanoUsd).toBeNull();
    expect(recorded).toEqual({
      costNanoUsd: cost.total,
      creditMicros: row.creditMicros,
    });
    // Run totals carry the credits; the balance counts them as used.
    expect((await refreshRunTotals(runId)).creditMicros).toBe(row.creditMicros);
    const [runRow] = await db.select().from(run).where(eq(run.id, runId));
    expect(runRow?.creditMicros).toBe(row.creditMicros);
    expect((await readCreditBalance(userId)).usedMicros).toBe(row.creditMicros);
  });

  it("keeps the markup a call started with when the setting changes", async () => {
    const userId = await seedUser("credits-markup");
    const { runId } = await seedRun(userId);
    let callKey = "";
    await withMarkup(1000, async () => {
      callKey = await startCall(runId, userId);
    });
    await withMarkup(50_000, async () => {
      // A re-executed insert of the same call keeps the first markup.
      await startModelCall({
        identity: {
          runId,
          stepId: callKey.split(":")[1] ?? "",
          attempt: 1,
        },
        spec: spec(userId),
        startedAt: Date.now(),
      });
      await recordResponseStart({
        callKey,
        servedModelId: MODEL,
        responseId: "msg_2",
        rawUsage: { input_tokens: 5000 },
      });
      await completeModelCall({
        callKey,
        finish: finishPart(5000, 1000),
        servedModelId: MODEL,
        responseId: "msg_2",
        requestId: undefined,
        timing: timing(),
      });
    });
    const row = await callRow(callKey);
    expect(row.creditMarkupBps).toBe(1000);
    expect(row.creditMicros).toBe(chargeMicros(row.costNanoUsd ?? 0, 1000));
  });

  it("charges an unpriced call at the requested model's price", async () => {
    const userId = await seedUser("credits-unpriced");
    const { runId } = await seedRun(userId);
    const callKey = await startCall(runId, userId);
    await completeModelCall({
      callKey,
      finish: finishPart(10_000, 2000),
      servedModelId: "claude-unknown-9",
      responseId: "msg_3",
      requestId: undefined,
      timing: timing(),
    });
    const fallback = await costOf(MODEL, {
      inputTokens: 10_000,
      inputTokenDetails: { noCacheTokens: 10_000 },
      outputTokens: 2000,
    });
    const row = await callRow(callKey);
    expect(row.costNanoUsd).toBeNull();
    expect(row.unpricedReason).toBe("unknown-model");
    expect(row.estimatedCostNanoUsd).toBe(fallback.total);
    expect(row.creditMicros).toBe(
      chargeMicros(fallback.total, row.creditMarkupBps ?? 0),
    );
    expect(row.creditMicros).toBeGreaterThan(0);
  });

  it("charges a stopped call for the output it streamed", async () => {
    const userId = await seedUser("credits-stopped");
    const { runId } = await seedRun(userId);
    const callKey = await startCall(runId, userId);
    await recordResponseStart({
      callKey,
      servedModelId: MODEL,
      responseId: "msg_4",
      rawUsage: { input_tokens: 8000 },
    });
    const inputOnly = await callRow(callKey);
    expect(inputOnly.creditMicros).toBeGreaterThan(0);

    // 7000 ASCII characters (2000 tokens) beat 5 s of streaming (300).
    const output: StoppedOutput = {
      ascii: 7000,
      other: 0,
      streamedMs: 5000,
      maxOutputTokens: 32_000,
    };
    await interruptModelCall({
      callKey,
      requestId: undefined,
      timing: timing(),
      output,
    });
    const row = await callRow(callKey);
    const outputTokens = estimateStoppedOutputTokens(output);
    expect(outputTokens).toBe(2000);
    const full = await costOf(MODEL, {
      inputTokens: 8000,
      inputTokenDetails: { noCacheTokens: 8000 },
      outputTokens,
    });
    expect(row.status).toBe("interrupted");
    // The provider-known cost stays the input side; the estimate is apart.
    expect(row.costNanoUsd).toBe(inputOnly.costNanoUsd);
    expect(row.outputTokens).toBe(0);
    expect(row.estimatedOutputTokens).toBe(outputTokens);
    expect(row.estimatedCostNanoUsd).toBe(full.output);
    expect(row.creditMicros).toBe(
      chargeMicros(full.total, row.creditMarkupBps ?? 0),
    );
    expect(row.creditMicros).toBeGreaterThan(inputOnly.creditMicros);

    // Recorded again (the run's end, a repeat): the same charge.
    await interruptModelCall({
      callKey,
      requestId: undefined,
      timing: timing(),
      output,
    });
    expect((await callRow(callKey)).creditMicros).toBe(row.creditMicros);
  });

  it("charges a stopped call by streaming time when its text undercounts", async () => {
    const userId = await seedUser("credits-stopped-thinking");
    const { runId } = await seedRun(userId);
    const callKey = await startCall(runId, userId);
    await recordResponseStart({
      callKey,
      servedModelId: MODEL,
      responseId: "msg_4b",
      rawUsage: { input_tokens: 8000 },
    });
    // A summarised thinking block: 40 s streamed, 350 characters shown.
    await interruptModelCall({
      callKey,
      requestId: undefined,
      timing: timing(),
      output: {
        ascii: 350,
        other: 0,
        streamedMs: 40_000,
        maxOutputTokens: 32_000,
      },
    });
    const row = await callRow(callKey);
    // 40 s at 60 tokens/s, not 100 tokens of characters.
    expect(row.estimatedOutputTokens).toBe(2400);
    const full = await costOf(MODEL, {
      inputTokens: 8000,
      inputTokenDetails: { noCacheTokens: 8000 },
      outputTokens: 2400,
    });
    expect(row.creditMicros).toBe(
      chargeMicros(full.total, row.creditMarkupBps ?? 0),
    );
  });
});

describe("the ledger", () => {
  it("keeps the calls, credits used and today's spend when a chat is deleted", async () => {
    const userId = await seedUser("credits-delete");
    const { chatId, runId } = await seedRun(userId);
    const callKey = await startCall(runId, userId);
    await completeModelCall({
      callKey,
      finish: finishPart(4000, 500),
      servedModelId: MODEL,
      responseId: "msg_5",
      requestId: undefined,
      timing: timing(),
    });
    const before = await getCreditBalance(userId);
    const spendBefore = await getTodaySpend({ userId });
    expect(before.usedMicros).toBeGreaterThan(0);

    await db.delete(chat).where(eq(chat.id, chatId));

    expect(await db.select().from(run).where(eq(run.id, runId))).toEqual([]);
    const row = await callRow(callKey);
    expect(row.runId).toBeNull();
    expect(await getCreditBalance(userId)).toEqual(before);
    expect(await getTodaySpend({ userId })).toEqual(spendBefore);
  });

  it("issues the sign-up grant once under concurrent reads", async () => {
    const userId = await seedUser("credits-signup");
    const { signupCreditMicros } = await readAppSettings();
    // Looking at an account does not issue it.
    expect(await readCreditBalance(userId)).toEqual({
      grantedMicros: 0,
      usedMicros: 0,
      remainingMicros: 0,
    });
    const balances = await Promise.all(
      Array.from({ length: 20 }, () => getCreditBalance(userId)),
    );
    for (const balance of balances) {
      expect(balance).toEqual({
        grantedMicros: signupCreditMicros,
        usedMicros: 0,
        remainingMicros: signupCreditMicros,
      });
    }
    const grants = await db
      .select()
      .from(creditGrant)
      .where(eq(creditGrant.userId, userId));
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ kind: "signup", createdBy: null });
    expect(DEFAULT_SIGNUP_CREDIT_MICROS).toBe(500 * MICRO_CREDITS_PER_CREDIT);
  });
});

describe("enforcement", () => {
  it("refuses a turn with no credits left, but not an admin's", async () => {
    const userId = await emptyAccount("credits-refused");
    const refused = await startChatTurn(
      chatRequest(),
      sessionUser(userId, false),
    );
    expect(refused.status).toBe(402);
    expect(await refused.json()).toMatchObject({
      error: { code: "out-of-credits", kind: "out-of-credits" },
    });

    // An admin at zero passes the credit check, and so does one who spent a
    // lot today (there is no spend cap): with every slot taken, the next
    // check refuses instead, so no run is started.
    const adminId = await emptyAccount("credits-admin");
    const { runId } = await seedRun(adminId, { exempt: true });
    const callKey = await startCall(runId, adminId);
    await db
      .update(modelCall)
      .set({ costNanoUsd: 1000 * 1_000_000_000 })
      .where(eq(modelCall.callKey, callKey));
    await db.insert(turnStart).values(
      Array.from({ length: MAX_CONCURRENT_RUNS_PER_USER }, () => ({
        userId: adminId,
      })),
    );
    const passed = await startChatTurn(
      chatRequest(),
      sessionUser(adminId, true),
    );
    expect(await passed.json()).toMatchObject({
      error: { code: "concurrency-limit" },
    });
  });

  it("stops a run in flight before its next model call once credits run out", async () => {
    const userId = await seedUser("credits-in-flight");
    await db
      .insert(creditGrant)
      .values({ userId, kind: "signup", amountMicros: 1 });
    const { runId } = await seedRun(userId);
    const first = await startCall(runId, userId);
    await completeModelCall({
      callKey: first,
      finish: finishPart(2000, 400),
      servedModelId: MODEL,
      responseId: "msg_6",
      requestId: undefined,
      timing: timing(),
    });
    expect((await getCreditBalance(userId)).remainingMicros).toBeLessThan(0);

    const next = await startCall(runId, userId).then(
      () => null,
      (error: unknown) => error,
    );
    expect(next).toMatchObject({ name: "FatalError" });
    expect(mapChatError(next).kind).toBe("out-of-credits");
    // No row for the refused call.
    const calls = await db
      .select({ callKey: modelCall.callKey })
      .from(modelCall)
      .where(eq(modelCall.runId, runId));
    expect(calls.map((call) => call.callKey)).toEqual([first]);

    // The title is charged but never blocked.
    await expect(startCall(runId, userId, "title")).resolves.toBeTruthy();
  });

  it("never blocks an exempt (admin's) run", async () => {
    const userId = await emptyAccount("credits-exempt");
    const { runId } = await seedRun(userId, { exempt: true });
    const callKey = await startCall(runId, userId);
    await completeModelCall({
      callKey,
      finish: finishPart(1000, 100),
      servedModelId: MODEL,
      responseId: "msg_7",
      requestId: undefined,
      timing: timing(),
    });
    // Metered all the same.
    expect((await callRow(callKey)).creditMicros).toBeGreaterThan(0);
    await expect(startCall(runId, userId)).resolves.toBeTruthy();
    const [exempt] = await db
      .select({ exempt: run.creditExempt })
      .from(run)
      .where(and(eq(run.id, runId), eq(run.userId, userId)));
    expect(exempt?.exempt).toBe(true);
  });
});

describe("a deleted account", () => {
  it("leaves its calls counted in everyone's spend and the admin totals", async () => {
    const userId = await seedUser("credits-deleted-spend");
    const { runId } = await seedRun(userId);
    const callKey = await startCall(runId, userId);
    await completeModelCall({
      callKey,
      finish: finishPart(6000, 800),
      servedModelId: MODEL,
      responseId: "msg_8",
      requestId: undefined,
      timing: timing(),
    });
    // Move the call to a day of its own, so nothing else counts in that day's figures (a future one: today's
    // spend counts everything from the day's start on).
    const cost = 250 * 1_000_000_000;
    const day = new Date(
      Date.UTC(2090, 0, 1 + Math.floor(Math.random() * 3000), 12),
    );
    await db
      .update(modelCall)
      .set({ createdAt: day, costNanoUsd: cost })
      .where(eq(modelCall.callKey, callKey));
    const window = {
      from: new Date(day.getTime() - 12 * 3600_000),
      to: new Date(day.getTime() + 12 * 3600_000),
    };
    const charged = (await callRow(callKey)).creditMicros;

    await db.delete(user).where(eq(user.id, userId));

    const row = await callRow(callKey);
    expect(row.userId).toBeNull();
    expect(row.creditMicros).toBe(charged);
    // Everyone's spend that day still counts it.
    expect(await getTodaySpend({ allUsers: true }, day)).toMatchObject({
      spentNanoUsd: cost,
      modelCalls: 1,
    });
    // The admin totals and top spenders: one row for deleted accounts.
    const summary = await getUsageSummary({ allUsers: true }, window);
    expect(summary.totals.costNanoUsd).toBe(cost);
    expect(await topSpenders(window, 10)).toEqual([
      expect.objectContaining({
        userId: null,
        name: null,
        email: null,
        costNanoUsd: cost,
        modelCalls: 1,
      }),
    ]);
    // Test data: this row is not the ledger of anyone left.
    await db.delete(modelCall).where(eq(modelCall.callKey, callKey));
  });
});

describe("sign-up credits per email", () => {
  async function signupGrants(userId: string) {
    return db
      .select()
      .from(creditGrant)
      .where(
        and(eq(creditGrant.userId, userId), eq(creditGrant.kind, "signup")),
      );
  }

  it("gives an account re-created with the same email nothing", async () => {
    const { signupCreditMicros } = await readAppSettings();
    expect(signupCreditMicros).toBeGreaterThan(0);
    const email = uniqueEmail("claim-again");
    const first = await seedUser("claim-first", email);
    expect((await getCreditBalance(first)).grantedMicros).toBe(
      signupCreditMicros,
    );
    await db.delete(user).where(eq(user.id, first));

    const again = await seedUser("claim-again", ` ${email.toUpperCase()}`);
    expect(await getCreditBalance(again)).toEqual({
      grantedMicros: 0,
      usedMicros: 0,
      remainingMicros: 0,
    });
    const grants = await signupGrants(again);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      amountMicros: 0,
      note: SIGNUP_ALREADY_CLAIMED_NOTE,
    });
  });

  it("gives a +tag variant of a claimed email nothing", async () => {
    const email = uniqueEmail("claim-plus");
    const [local, domain] = email.split("@");
    const first = await seedUser("claim-plus", email);
    expect((await getCreditBalance(first)).grantedMicros).toBeGreaterThan(0);
    await releaseMailbox(first);
    const variant = await seedUser("claim-plus-2", `${local}+2@${domain}`);
    expect((await getCreditBalance(variant)).grantedMicros).toBe(0);
    expect((await signupGrants(variant))[0]?.note).toBe(
      SIGNUP_ALREADY_CLAIMED_NOTE,
    );
  });

  it("gives one of two accounts of one mailbox the credits under concurrent reads", async () => {
    const { signupCreditMicros } = await readAppSettings();
    const email = uniqueEmail("claim-race");
    const [local, domain] = email.split("@");
    const a = await seedUser("claim-race-a", email);
    await releaseMailbox(a);
    const b = await seedUser("claim-race-b", `${local}+b@${domain}`);
    const balances = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        getCreditBalance(index % 2 === 0 ? a : b),
      ),
    );
    const grantsA = await signupGrants(a);
    const grantsB = await signupGrants(b);
    expect(grantsA).toHaveLength(1);
    expect(grantsB).toHaveLength(1);
    const amounts = [grantsA[0]?.amountMicros, grantsB[0]?.amountMicros];
    expect(amounts).toHaveLength(2);
    expect(amounts).toContain(0);
    expect(amounts).toContain(signupCreditMicros);
    // Every read saw the one grant its account got.
    for (const [index, balance] of balances.entries()) {
      const grant = (index % 2 === 0 ? grantsA : grantsB)[0];
      expect(balance.grantedMicros).toBe(grant?.amountMicros);
    }
  });

  it("gives a different email the full amount", async () => {
    const { signupCreditMicros } = await readAppSettings();
    const first = await seedUser("claim-own-1");
    const second = await seedUser("claim-own-2");
    expect((await getCreditBalance(first)).grantedMicros).toBe(
      signupCreditMicros,
    );
    expect((await getCreditBalance(second)).grantedMicros).toBe(
      signupCreditMicros,
    );
    expect((await signupGrants(second))[0]?.note).toBeNull();
  });
});

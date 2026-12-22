import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, desc, eq, inArray, like, sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { adminEvent, appSetting, userBan } from "@/db/schema/admin";
import { session, user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { referral } from "@/db/schema/referral";
import * as actions from "@/lib/admin/actions";
import { readAppSettings } from "@/lib/admin/enforcement";
import { parseAdminUserDetail } from "@/lib/admin/filters";
import { getReferralFigures, listAdminReferrals } from "@/lib/admin/referrals";
import { getAdminUsage } from "@/lib/admin/usage";
import { getAdminUser } from "@/lib/admin/user-detail";
import type { ModelFinishPart } from "@/lib/ai/chat/model-types";
import {
  completeModelCall,
  refreshRunTotals,
  startModelCall,
} from "@/lib/ai/chat/usage-store";
import {
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { confirmPassword } from "@/lib/auth/actions";
import { type AdminContext, requireAdminApi } from "@/lib/auth/session";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { chargeMicros } from "@/lib/credits/math";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
  uniqueEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));

/** Set to make the next audit insert fail (to prove the change rolls back). */
const failures = { auditInsert: false };
vi.mock("@/lib/admin/audit", async (original) => {
  const audit = await original<typeof import("@/lib/admin/audit")>();
  return {
    ...audit,
    insertAdminEvent: async (
      ...args: Parameters<typeof audit.insertAdminEvent>
    ) => {
      if (failures.auditInsert) {
        failures.auditInsert = false;
        throw new Error("audit insert failed (test)");
      }
      return audit.insertAdminEvent(...args);
    },
  };
});

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * The admin's credit controls against the real database and auth: the
 * markup and sign-up settings, adjusting one user's credits, each written
 * with its audit row in one transaction, refused for admins and for the
 * acting admin, bounded, sudo-only, a 404 for everyone else; and the admin
 * screens' credit figures.
 */

const run$ = promisify(execFile);
const MODEL = "claude-opus-5-6";
const credits = (n: number) => n * MICRO_CREDITS_PER_CREDIT;

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

async function enableTwoFactor(account: Account): Promise<void> {
  const enable = await authFetch(account.browser, "/two-factor/enable", {
    body: { password: account.password },
  });
  expect(enable.status).toBe(200);
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  const verified = await authFetch(account.browser, "/two-factor/verify-totp", {
    body: { code: totp(secret) },
  });
  expect(verified.status).toBe(200);
}

function as(account: { browser: Browser } | null) {
  setRequestHeaders(
    account
      ? account.browser.headers({
          "x-app-peer-ip": "203.0.113.9",
          "user-agent": "admin-credits-itest",
        })
      : new Headers(),
  );
}

let full: Account;
let otherAdmin: Account;
let normal: Account;
let target: Account;
let fullAdmin: AdminContext;
const SETTINGS_BEFORE: {
  creditMarkupBps: number | null;
  signupCreditMicros: number | null;
} = { creditMarkupBps: null, signupCreditMicros: null };

beforeAll(async () => {
  await clearRateLimits();
  const settings = await readAppSettings();
  SETTINGS_BEFORE.creditMarkupBps = settings.creditMarkupBpsSetting;
  SETTINGS_BEFORE.signupCreditMicros = settings.signupCreditMicrosSetting;
  full = await createVerifiedUser("credits-admin");
  await clearRateLimits();
  await enableTwoFactor(full);
  otherAdmin = await createVerifiedUser("credits-admin2");
  await clearRateLimits();
  await enableTwoFactor(otherAdmin);
  normal = await createVerifiedUser("credits-normal");
  await clearRateLimits();
  target = await createVerifiedUser("credits-target");
  await clearRateLimits();
  for (const account of [full, otherAdmin]) {
    const granted = await run$(process.execPath, [
      "scripts/admin.mts",
      "grant",
      account.email,
    ]);
    expect(granted.stdout + granted.stderr).toMatch(/admin/i);
  }
  as(full);
  await unlockAdmin(full.id);
  fullAdmin = await requireAdminApi();
  // Fresh password confirmation (sudo) for the tests that act.
  expect((await confirmPassword({ password: full.password })).ok).toBe(true);
});

// Admin actions are rate limited per admin (30 a minute).
beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  // Leave the settings as they were (a dev server may share the database).
  await db
    .insert(appSetting)
    .values({ id: true, ...SETTINGS_BEFORE })
    .onConflictDoUpdate({ target: appSetting.id, set: SETTINGS_BEFORE });
  await db
    .delete(adminEvent)
    .where(
      and(
        like(adminEvent.actorLabel, "%@itest.example.com"),
        inArray(adminEvent.action, [
          "settings.credit_markup",
          "settings.signup_credits",
          "settings.referral_terms",
        ]),
      ),
    );
  await db
    .delete(adminEvent)
    .where(like(adminEvent.targetEmail, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

async function eventsOf(action: string, actorId = full.id) {
  return db
    .select()
    .from(adminEvent)
    .where(
      and(eq(adminEvent.action, action), eq(adminEvent.actorUserId, actorId)),
    )
    .orderBy(desc(adminEvent.createdAt), desc(adminEvent.id));
}

async function eventCount(): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(adminEvent);
  return Number(row?.n);
}

async function grantsOf(userId: string) {
  return db
    .select()
    .from(creditGrant)
    .where(and(eq(creditGrant.userId, userId), eq(creditGrant.kind, "admin")))
    .orderBy(creditGrant.createdAt);
}

const NOT_FOUND = { ok: false, status: 404, error: "Not found." };

describe("everyone but a full admin", () => {
  it("gets the ordinary 404 result from every credit action", async () => {
    for (const who of [null, normal]) {
      as(who);
      expect(await actions.setCreditMarkup({ markupPercent: 0 })).toEqual(
        NOT_FOUND,
      );
      expect(await actions.setSignupCredits({ credits: 1 })).toEqual(NOT_FOUND);
      expect(
        await actions.adjustUserCredits({
          userId: target.id,
          credits: 1000,
          reason: "x",
        }),
      ).toEqual(NOT_FOUND);
    }
    expect(await grantsOf(target.id)).toEqual([]);
    expect((await readAppSettings()).creditMarkupBpsSetting).toBe(
      SETTINGS_BEFORE.creditMarkupBps,
    );
  });
});

describe("sudo", () => {
  it("is required by every credit action, then they work", async () => {
    const sudoAdmin = await createVerifiedUser("credits-sudo");
    await clearRateLimits();
    await enableTwoFactor(sudoAdmin);
    await run$(process.execPath, [
      "scripts/admin.mts",
      "grant",
      sudoAdmin.email,
    ]);
    as(sudoAdmin);
    await unlockAdmin(sudoAdmin.id);
    await db
      .update(session)
      .set({ reauthenticatedAt: null })
      .where(eq(session.userId, sudoAdmin.id));
    const stale = {
      ok: false,
      status: 403,
      code: "reauthenticate",
      error: "Confirm your password to continue.",
    };
    expect(await actions.setCreditMarkup({ markupPercent: 50 })).toEqual(stale);
    expect(await actions.setSignupCredits({ credits: 10 })).toEqual(stale);
    expect(
      await actions.adjustUserCredits({
        userId: target.id,
        credits: 5,
        reason: "sudo test",
      }),
    ).toEqual(stale);
    expect(await grantsOf(target.id)).toEqual([]);
    expect(await eventsOf("settings.credit_markup", sudoAdmin.id)).toEqual([]);

    expect((await confirmPassword({ password: sudoAdmin.password })).ok).toBe(
      true,
    );
    expect(
      await actions.adjustUserCredits({
        userId: target.id,
        credits: 5,
        reason: "sudo test",
      }),
    ).toMatchObject({ ok: true, data: { amountMicros: credits(5) } });
    // Leave no grant behind for the next tests' arithmetic: a correction.
    expect(
      await actions.adjustUserCredits({
        userId: target.id,
        credits: -5,
        reason: "undo sudo test",
      }),
    ).toMatchObject({ ok: true });
  });
});

describe("the markup", () => {
  it("sets the percentage as basis points, with its audit row, and resets", async () => {
    as(full);
    expect(await actions.setCreditMarkup({ markupPercent: 12.5 })).toEqual({
      ok: true,
      data: { bps: 1250, inForceBps: 1250 },
    });
    const settings = await readAppSettings();
    expect(settings.creditMarkupBps).toBe(1250);
    expect(settings.creditMarkupBpsSetting).toBe(1250);
    expect(settings.updatedBy).toBe(full.id);
    const [set] = await eventsOf("settings.credit_markup");
    expect(set).toMatchObject({
      actorLabel: full.email,
      targetUserId: null,
      ip: "203.0.113.9",
      details: {
        previousBps: SETTINGS_BEFORE.creditMarkupBps,
        bps: 1250,
        previousInForceBps:
          SETTINGS_BEFORE.creditMarkupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
        inForceBps: 1250,
      },
    });

    expect(await actions.setCreditMarkup({ markupPercent: null })).toEqual({
      ok: true,
      data: { bps: null, inForceBps: DEFAULT_CREDIT_MARKUP_BPS },
    });
    expect((await readAppSettings()).creditMarkupBpsSetting).toBeNull();
    const [reset] = await eventsOf("settings.credit_markup");
    expect(reset?.details).toEqual({
      previousBps: 1250,
      bps: null,
      previousInForceBps: 1250,
      inForceBps: DEFAULT_CREDIT_MARKUP_BPS,
    });
  });

  it("is bounded to 0..1000% in hundredths", async () => {
    as(full);
    const before = await eventCount();
    for (const markupPercent of [-1, 1000.01, 2000, 12.345, Number.NaN]) {
      expect(
        await actions.setCreditMarkup({ markupPercent }),
        String(markupPercent),
      ).toMatchObject({ ok: false, status: 400 });
    }
    expect(
      await actions.setCreditMarkup({ markupPercent: "75" }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(await eventCount()).toBe(before);
    expect(await actions.setCreditMarkup({ markupPercent: 1000 })).toEqual({
      ok: true,
      data: { bps: 100_000, inForceBps: 100_000 },
    });
    expect(await actions.setCreditMarkup({ markupPercent: 0 })).toEqual({
      ok: true,
      data: { bps: 0, inForceBps: 0 },
    });
    await actions.setCreditMarkup({ markupPercent: null });
  });

  it("rolls back the change when its audit row cannot be written", async () => {
    as(full);
    const before = await readAppSettings();
    failures.auditInsert = true;
    const result = await actions.setCreditMarkup({ markupPercent: 33 });
    expect(result).toMatchObject({ ok: false, status: 500 });
    expect((await readAppSettings()).creditMarkupBpsSetting).toBe(
      before.creditMarkupBpsSetting,
    );
  });

  it("never changes what calls already made were charged", async () => {
    as(full);
    const chatId = crypto.randomUUID();
    const answerId = crypto.randomUUID();
    const runId = `wrun_test_${crypto.randomUUID()}`;
    await db.insert(chat).values({
      id: chatId,
      userId: target.id,
      modelId: MODEL,
      effort: "medium",
    });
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
      userId: target.id,
      assistantMessageId: answerId,
      trigger: "submit",
      requestedModelId: MODEL,
      effort: "medium",
    });
    const call = async (stepId: string) => {
      const callKey = await startModelCall({
        identity: { runId, stepId, attempt: 1 },
        spec: {
          provider: "mock",
          modelId: MODEL,
          userId: target.id,
          purpose: "chat",
        },
        startedAt: Date.now(),
      });
      await completeModelCall({
        callKey,
        finish: {
          type: "finish",
          finishReason: { unified: "stop", raw: "end_turn" },
          usage: {
            inputTokens: {
              total: 10_000,
              noCache: 10_000,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 2000, text: 2000, reasoning: 0 },
            raw: { input_tokens: 10_000, output_tokens: 2000 },
          },
        } as ModelFinishPart,
        servedModelId: MODEL,
        responseId: `msg_${stepId}`,
        requestId: `req_${stepId}`,
        timing: {
          startedAt: Date.now() - 1000,
          firstOutputAt: Date.now() - 900,
          finishedAt: Date.now(),
          reasoningMs: [],
        },
      });
      const [row] = await db
        .select()
        .from(modelCall)
        .where(eq(modelCall.callKey, callKey));
      if (!row) {
        throw new Error("no call row");
      }
      return row;
    };
    const markupBefore = (await readAppSettings()).creditMarkupBps;
    const first = await call("step_before");
    expect(first.creditMarkupBps).toBe(markupBefore);
    expect(await actions.setCreditMarkup({ markupPercent: 500 })).toMatchObject(
      { ok: true },
    );
    try {
      const second = await call("step_after");
      await refreshRunTotals(runId);
      const [again] = await db
        .select()
        .from(modelCall)
        .where(eq(modelCall.id, first.id));
      expect(again?.creditMarkupBps).toBe(first.creditMarkupBps);
      expect(again?.creditMicros).toBe(first.creditMicros);
      expect(second.creditMarkupBps).toBe(50_000);
      expect(second.creditMicros).toBe(
        chargeMicros(second.costNanoUsd ?? 0, 50_000),
      );
      expect(second.creditMicros).toBeGreaterThan(first.creditMicros);
      // The admin's view: the run's credits and the window's charge.
      const detail = await getAdminUser(
        fullAdmin,
        target.id,
        parseAdminUserDetail({}),
      );
      expect(
        detail?.runs.rows.find((row) => row.id === runId)?.creditMicros,
      ).toBe(first.creditMicros + second.creditMicros);
      expect(detail?.usage.credits?.creditMicros).toBe(
        first.creditMicros + second.creditMicros,
      );
      const usage = await getAdminUsage(fullAdmin, "7d");
      expect(usage.summary.credits?.creditMicros).toBeGreaterThanOrEqual(
        first.creditMicros + second.creditMicros,
      );
    } finally {
      await actions.setCreditMarkup({ markupPercent: null });
    }
  });
});

describe("the sign-up credits", () => {
  it("set whole credits, with the audit row, apply to grants issued later only", async () => {
    as(full);
    // An account whose grant is issued now, under the current amount.
    const early = await createVerifiedUser("credits-early");
    await clearRateLimits();
    const issued = await getCreditBalance(early.id);
    expect(await actions.setSignupCredits({ credits: 1234 })).toEqual({
      ok: true,
      data: { micros: credits(1234), inForceMicros: credits(1234) },
    });
    try {
      const [event] = await eventsOf("settings.signup_credits");
      expect(event?.details).toEqual({
        previousMicros: SETTINGS_BEFORE.signupCreditMicros,
        micros: credits(1234),
        previousInForceMicros:
          SETTINGS_BEFORE.signupCreditMicros ?? DEFAULT_SIGNUP_CREDIT_MICROS,
        inForceMicros: credits(1234),
      });
      // The early account keeps what it was given; a later one gets 1234.
      expect((await readCreditBalance(early.id)).grantedMicros).toBe(
        issued.grantedMicros,
      );
      const late = await createVerifiedUser("credits-late");
      await clearRateLimits();
      expect((await getCreditBalance(late.id)).grantedMicros).toBe(
        credits(1234),
      );
    } finally {
      expect(await actions.setSignupCredits({ credits: null })).toMatchObject({
        ok: true,
        data: { micros: null, inForceMicros: DEFAULT_SIGNUP_CREDIT_MICROS },
      });
    }
  });

  it("are bounded to whole credits from 0 to 100,000", async () => {
    as(full);
    const before = await eventCount();
    for (const value of [-1, 1.5, 100_001, Number.POSITIVE_INFINITY]) {
      expect(
        await actions.setSignupCredits({ credits: value }),
        String(value),
      ).toMatchObject({ ok: false, status: 400 });
    }
    expect(await eventCount()).toBe(before);
    expect(await actions.setSignupCredits({ credits: 0 })).toMatchObject({
      ok: true,
      data: { micros: 0 },
    });
    expect(await actions.setSignupCredits({ credits: 100_000 })).toMatchObject({
      ok: true,
      data: { micros: credits(100_000) },
    });
    await actions.setSignupCredits({ credits: null });
  });
});

describe("adjusting a user's credits", () => {
  it("adds and removes credits, each grant with its audit row", async () => {
    as(full);
    const start = await readCreditBalance(target.id);
    const added = await actions.adjustUserCredits({
      userId: target.id,
      credits: 250,
      reason: "  Refund for the outage  ",
    });
    expect(added).toMatchObject({
      ok: true,
      data: {
        amountMicros: credits(250),
        remainingMicros: start.remainingMicros + credits(250),
      },
    });
    // Removal below zero is allowed.
    const removed = await actions.adjustUserCredits({
      userId: target.id,
      credits: -(250 + 1000),
      reason: "Clawback",
    });
    expect(removed).toMatchObject({
      ok: true,
      data: {
        amountMicros: -credits(1250),
        remainingMicros: start.remainingMicros - credits(1000),
      },
    });
    expect((await readCreditBalance(target.id)).remainingMicros).toBe(
      start.remainingMicros - credits(1000),
    );
    const grants = (await grantsOf(target.id)).slice(-2);
    expect(grants).toMatchObject([
      {
        kind: "admin",
        amountMicros: credits(250),
        note: "Refund for the outage",
        createdBy: full.id,
      },
      { kind: "admin", amountMicros: -credits(1250), note: "Clawback" },
    ]);
    const events = await db
      .select()
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.targetUserId, target.id),
          eq(adminEvent.action, "user.credit_adjust"),
          eq(adminEvent.actorUserId, full.id),
        ),
      )
      .orderBy(adminEvent.createdAt);
    expect(events.map((event) => event.details)).toEqual([
      {
        grantId: grants[0]?.id,
        amountMicros: credits(250),
        reason: "Refund for the outage",
        remainingMicros: start.remainingMicros + credits(250),
      },
      {
        grantId: grants[1]?.id,
        amountMicros: -credits(1250),
        reason: "Clawback",
        remainingMicros: start.remainingMicros - credits(1000),
      },
    ]);
    expect(events[0]).toMatchObject({
      targetEmail: target.email,
      userAgent: "admin-credits-itest",
    });
    // The admin's view of the account.
    const detail = await getAdminUser(
      fullAdmin,
      target.id,
      parseAdminUserDetail({}),
    );
    expect(detail?.credits.balance.remainingMicros).toBe(
      start.remainingMicros - credits(1000),
    );
    expect(detail?.credits.grants[0]).toMatchObject({
      kind: "admin",
      amountMicros: -credits(1250),
      note: "Clawback",
      createdByEmail: full.email,
    });
  });

  it("never issues the sign-up grant when an admin looks", async () => {
    const fresh = await createVerifiedUser("credits-untouched");
    await clearRateLimits();
    const detail = await getAdminUser(
      fullAdmin,
      fresh.id,
      parseAdminUserDetail({}),
    );
    expect(detail?.credits).toMatchObject({
      signupGrantIssued: false,
      grants: [],
      grantsTotal: 0,
      balance: { grantedMicros: 0, usedMicros: 0, remainingMicros: 0 },
    });
    expect(
      await db
        .select()
        .from(creditGrant)
        .where(eq(creditGrant.userId, fresh.id)),
    ).toEqual([]);
  });

  it("refuses admins, the acting admin, unknown users, and writes nothing", async () => {
    as(full);
    const before = await eventCount();
    for (const userId of [full.id, otherAdmin.id]) {
      const result = await actions.adjustUserCredits({
        userId,
        credits: 100,
        reason: "x",
      });
      expect(result.ok).toBe(false);
      expect([400, 403]).toContain(result.ok ? 0 : result.status);
      expect(await grantsOf(userId)).toEqual([]);
    }
    expect(
      await actions.adjustUserCredits({
        userId: crypto.randomUUID(),
        credits: 100,
        reason: "x",
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(await eventCount()).toBe(before);
  });

  it("is bounded: whole, non-zero, at most 1,000,000 either way, with a reason", async () => {
    as(full);
    const count = (await grantsOf(target.id)).length;
    const before = await eventCount();
    for (const input of [
      { credits: 0, reason: "x" },
      { credits: 1.5, reason: "x" },
      { credits: 1_000_001, reason: "x" },
      { credits: -1_000_001, reason: "x" },
      { credits: 10, reason: "   " },
      { credits: 10, reason: "x".repeat(501) },
      { credits: "10", reason: "x" },
    ]) {
      expect(
        await actions.adjustUserCredits({ userId: target.id, ...input }),
        JSON.stringify(input).slice(0, 60),
      ).toMatchObject({ ok: false, status: 400 });
    }
    expect((await grantsOf(target.id)).length).toBe(count);
    expect(await eventCount()).toBe(before);
    for (const amount of [1_000_000, -1_000_000]) {
      expect(
        await actions.adjustUserCredits({
          userId: target.id,
          credits: amount,
          reason: "bounds",
        }),
      ).toMatchObject({ ok: true });
    }
  });

  it("rolls back the grant when its audit row cannot be written", async () => {
    as(full);
    const count = (await grantsOf(target.id)).length;
    failures.auditInsert = true;
    const result = await actions.adjustUserCredits({
      userId: target.id,
      credits: 77,
      reason: "should roll back",
    });
    expect(result).toMatchObject({ ok: false, status: 500 });
    expect((await grantsOf(target.id)).length).toBe(count);
  });

  it("keeps the grant history after the acting admin's account is deleted", async () => {
    // A grant's author is `set null`; the grant and its amount stay.
    const temp = await createVerifiedUser("credits-temp-admin");
    await clearRateLimits();
    await enableTwoFactor(temp);
    await run$(process.execPath, ["scripts/admin.mts", "grant", temp.email]);
    as(temp);
    await unlockAdmin(temp.id);
    expect((await confirmPassword({ password: temp.password })).ok).toBe(true);
    expect(
      await actions.adjustUserCredits({
        userId: target.id,
        credits: 3,
        reason: "by a temporary admin",
      }),
    ).toMatchObject({ ok: true });
    await db.delete(user).where(eq(user.id, temp.id));
    const detail = await getAdminUser(
      fullAdmin,
      target.id,
      parseAdminUserDetail({}),
    );
    expect(
      detail?.credits.grants.find(
        (grant) => grant.note === "by a temporary admin",
      ),
    ).toMatchObject({ amountMicros: credits(3), createdByEmail: null });
  });
});

describe("referrals", () => {
  /** Someone who subscribed through the inviter; their reward waits. */
  async function waiting(referrerId: string) {
    const [invitee] = await db
      .insert(user)
      .values({
        name: "Omar Ali",
        email: uniqueEmail("credits-invited"),
        emailVerified: true,
      })
      .returning({ id: user.id, email: user.email });
    const [row] = await db
      .insert(referral)
      .values({
        referrerId,
        inviteeId: invitee?.id,
        status: "review",
        flags: ["same-network"],
        referrerRewardMicros: credits(500),
        inviteeRewardMicros: credits(500),
        holdDays: 7,
        convertedAt: new Date(),
        confirmedAt: new Date(),
      })
      .returning({ id: referral.id });
    return {
      id: row?.id ?? "",
      email: invitee?.email ?? "",
      inviteeId: invitee?.id ?? "",
    };
  }

  const rewardsOf = (userId: string) =>
    db
      .select({ amount: creditGrant.amountMicros })
      .from(creditGrant)
      .where(
        and(eq(creditGrant.userId, userId), eq(creditGrant.kind, "referral")),
      );

  it("are nobody else's to change", async () => {
    const { id } = await waiting(target.id);
    for (const who of [null, normal]) {
      as(who);
      expect(await actions.approveReferral({ id })).toEqual(NOT_FOUND);
      expect(await actions.rejectReferral({ id })).toEqual(NOT_FOUND);
      expect(await actions.setReferralsEnabled({ enabled: false })).toEqual(
        NOT_FOUND,
      );
      expect(
        await actions.setReferralTerms({
          referrerCredits: 1,
          inviteeCredits: 1,
          holdDays: 0,
          monthlyCap: 1,
        }),
      ).toEqual(NOT_FOUND);
    }
    expect(await rewardsOf(target.id)).toEqual([]);
    expect((await readAppSettings()).referralsEnabled).toBe(true);
  });

  it("are approved and rejected once, on the record", async () => {
    as(full);
    const yes = await waiting(target.id);
    const no = await waiting(target.id);
    const both = await Promise.all([
      actions.approveReferral({ id: yes.id }),
      actions.approveReferral({ id: yes.id }),
    ]);
    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(await eventsOf("referral.approve")).toHaveLength(1);
    expect(await rewardsOf(target.id)).toEqual([{ amount: credits(500) }]);
    expect((await eventsOf("referral.approve"))[0]).toMatchObject({
      targetEmail: target.email,
      details: { inviteeEmail: yes.email, micros: credits(500) },
    });

    expect(await actions.rejectReferral({ id: no.id })).toMatchObject({
      ok: true,
    });
    expect(await actions.rejectReferral({ id: no.id })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await actions.approveReferral({ id: no.id })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await rewardsOf(target.id)).toHaveLength(1);
    expect(await eventsOf("referral.reject")).toHaveLength(1);
  });

  it("cost the invited person nothing when only the inviter is suspended", async () => {
    as(full);
    const suspended = await createVerifiedUser("credits-suspended");
    await clearRateLimits();
    await db.insert(userBan).values({ userId: suspended.id, reason: "test" });
    const kept = await waiting(suspended.id);
    const lost = await waiting(target.id);
    for (const { id, inviteeId } of [kept, lost]) {
      await db.insert(creditGrant).values({
        userId: inviteeId,
        kind: "referral",
        amountMicros: credits(500),
        referralId: id,
      });
      expect(await actions.rejectReferral({ id })).toMatchObject({ ok: true });
    }
    const left = async (userId: string) =>
      (await readCreditBalance(userId)).remainingMicros;
    expect(await left(kept.inviteeId)).toBe(credits(500));
    expect(await left(lost.inviteeId)).toBe(0);
  });

  it("are never an admin's own to approve", async () => {
    as(full);
    const { id } = await waiting(full.id);
    expect(await actions.approveReferral({ id })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await rewardsOf(full.id)).toEqual([]);
  });

  it("have terms within bounds, null for the default", async () => {
    as(full);
    const set = (values: Partial<Record<string, number | null>>) =>
      actions.setReferralTerms({
        referrerCredits: null,
        inviteeCredits: null,
        holdDays: null,
        monthlyCap: null,
        ...values,
      });
    for (const bad of [
      { referrerCredits: -1 },
      { inviteeCredits: 1.5 },
      { holdDays: 91 },
      { monthlyCap: 1_000_000 },
    ]) {
      expect(await set(bad)).toMatchObject({ ok: false, status: 400 });
    }
    expect(await set({ referrerCredits: 250, holdDays: 0 })).toMatchObject({
      ok: true,
      data: { referrerRewardMicros: credits(250), holdDays: 0 },
    });
    expect((await readAppSettings()).referralTerms).toEqual({
      referrerRewardMicros: credits(250),
      inviteeRewardMicros: credits(500),
      holdDays: 0,
      monthlyCap: 20,
    });
    expect(await set({})).toMatchObject({ ok: true });
    expect((await eventsOf("settings.referral_terms"))[0]?.details).toEqual({
      previous: expect.objectContaining({ holdDays: 0 }),
      terms: expect.objectContaining({ holdDays: 7 }),
    });
  });

  it("add up on the admin page", async () => {
    as(full);
    const figures = await getReferralFigures(fullAdmin, { preset: "30d" });
    expect(figures.joined).toBeGreaterThanOrEqual(4);
    expect(figures.converted).toBeGreaterThanOrEqual(4);
    expect(figures.creditMicros).toBeGreaterThanOrEqual(credits(500));
    // 500 credits at the default markup of 75%.
    expect(figures.costNanoUsd / figures.creditMicros).toBeCloseTo(
      10 / 1.75,
      1,
    );
    expect(figures.topInviters.map((row) => row.id)).toContain(target.id);
    const review = await listAdminReferrals(fullAdmin, {
      status: "review",
      page: 1,
      pageSize: 100,
    });
    expect(review.rows.every((row) => row.status === "review")).toBe(true);
    expect(review.inReview).toBe(review.total);
  });
});

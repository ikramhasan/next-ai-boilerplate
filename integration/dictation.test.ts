import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { modelCall } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { readAppSettings } from "@/lib/admin/enforcement";
import { getUsageSummary } from "@/lib/ai/chat/data";
import {
  DICTATION_MAX_SESSION_SECONDS,
  DICTATION_MODEL_ID,
  DICTATION_START_RATE_LIMIT,
} from "@/lib/ai/limits";
import type { SessionUser } from "@/lib/auth/session";
import { getCreditBalance } from "@/lib/credits/balance";
import { chargeMicros } from "@/lib/credits/math";
import { dictationCostNanoUsd, dictationReserve } from "@/lib/dictation/charge";
import {
  type DictationSession,
  dictationErrorSchema,
  dictationSessionSchema,
} from "@/lib/dictation/protocol";
import { endDictation, startDictationSession } from "@/lib/dictation/sessions";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Dictation sessions against the real database, through the routes' own
 * functions: a session is one `model_call` row of purpose `dictation`,
 * charged the full cap when it opens and settled to the server-measured
 * time when it ends; a stale session is settled by the next start; a key
 * Soniox refused leaves no row; the balance follows every step.
 */

// Lets a test switch off the mock or set a Soniox key for one call.
const envOverrides = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("@/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/env")>();
  return {
    env: new Proxy(actual.env, {
      get: (target, key: string) =>
        key in envOverrides
          ? envOverrides[key]
          : (target as Record<string, unknown>)[key],
    }),
  };
});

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

function sessionUser(id: string, isAdmin = false): SessionUser {
  return {
    id,
    name: "dictation",
    email: `${id}@example.com`,
    image: null,
    emailVerified: true,
    twoFactorEnabled: isAdmin,
    createdAt: new Date(),
    isAdmin,
    adminNeedsTwoFactor: false,
  };
}

async function start(userId: string, isAdmin = false) {
  const response = await startDictationSession(sessionUser(userId, isAdmin));
  return { response, body: (await response.json()) as unknown };
}

async function startOk(userId: string): Promise<DictationSession> {
  const { response, body } = await start(userId);
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return dictationSessionSchema.parse(body);
}

async function rowOf(id: string) {
  const [row] = await db.select().from(modelCall).where(eq(modelCall.id, id));
  if (!row) {
    throw new Error(`no row ${id}`);
  }
  return row;
}

/** Move a session's start into the past, as if it had run that long. */
async function backdate(id: string, ms: number) {
  await db
    .update(modelCall)
    .set({
      startedAt: sql`${modelCall.startedAt} - ${`${ms} milliseconds`}::interval`,
    })
    .where(eq(modelCall.id, id));
}

async function dictationRows(userId: string) {
  return db
    .select()
    .from(modelCall)
    .where(
      and(eq(modelCall.userId, userId), eq(modelCall.purpose, "dictation")),
    );
}

afterEach(() => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("a dictation session", () => {
  it("is charged the full cap at start and settled to the measured time at end", async () => {
    const userId = await seedUser("dictation-lifecycle");
    const before = await getCreditBalance(userId);
    const { creditMarkupBps } = await readAppSettings();
    const reserve = dictationReserve(creditMarkupBps);

    const session = await startOk(userId);
    expect(session).toEqual({
      id: session.id,
      mode: "mock",
      maxSeconds: DICTATION_MAX_SESSION_SECONDS,
    });
    const started = await rowOf(session.id);
    expect(started).toMatchObject({
      runId: null,
      userId,
      callKey: `dictation:${session.id}`,
      purpose: "dictation",
      status: "started",
      requestedModelId: DICTATION_MODEL_ID,
      servedModelId: DICTATION_MODEL_ID,
      creditMarkupBps,
      costNanoUsd: reserve.costNanoUsd,
      creditMicros: reserve.creditMicros,
      totalTokens: 0,
      finishedAt: null,
    });
    expect((await getCreditBalance(userId)).remainingMicros).toBe(
      before.remainingMicros - reserve.creditMicros,
    );

    await backdate(session.id, 30_000);
    const ended = await endDictation(sessionUser(userId), session.id);
    expect(ended.status).toBe(204);
    const settled = await rowOf(session.id);
    expect(settled.status).toBe("completed");
    expect(settled.finishedAt).not.toBeNull();
    expect(settled.latencyMs).toBeGreaterThanOrEqual(30_000);
    expect(settled.latencyMs).toBeLessThan(35_000);
    const seconds = (settled.price as { billedSeconds: number }).billedSeconds;
    expect(seconds).toBe(Math.ceil((settled.latencyMs ?? 0) / 1000));
    expect(settled.costNanoUsd).toBe(dictationCostNanoUsd(seconds));
    expect(settled.creditMicros).toBe(
      chargeMicros(dictationCostNanoUsd(seconds), creditMarkupBps),
    );
    expect(settled.creditMicros).toBeLessThan(reserve.creditMicros);
    expect((await getCreditBalance(userId)).remainingMicros).toBe(
      before.remainingMicros - settled.creditMicros,
    );

    // Counted in the usage figures like any other call, as its own model.
    const summary = await getUsageSummary(
      { userId },
      {
        from: new Date(Date.now() - 60_000),
        to: new Date(Date.now() + 60_000),
      },
    );
    expect(summary.byModel.map((row) => row.model)).toEqual([
      DICTATION_MODEL_ID,
    ]);
    expect(summary.totals.costNanoUsd).toBe(settled.costNanoUsd);
    expect(summary.totals.interruptedCalls).toBe(0);
    expect(summary.credits?.creditMicros).toBe(settled.creditMicros);
  });

  it("ends once: a second end changes nothing and still answers 204", async () => {
    const userId = await seedUser("dictation-idempotent");
    const session = await startOk(userId);
    await backdate(session.id, 5000);
    expect((await endDictation(sessionUser(userId), session.id)).status).toBe(
      204,
    );
    const first = await rowOf(session.id);
    await backdate(session.id, 60_000);
    expect((await endDictation(sessionUser(userId), session.id)).status).toBe(
      204,
    );
    const second = await rowOf(session.id);
    expect(second.status).toBe("completed");
    expect(second.creditMicros).toBe(first.creditMicros);
    expect(second.latencyMs).toBe(first.latencyMs);
    expect(second.finishedAt).toEqual(first.finishedAt);
  });

  it("answers 404 for someone else's session, an unknown id and a malformed one", async () => {
    const owner = await seedUser("dictation-owner");
    const other = await seedUser("dictation-other");
    const session = await startOk(owner);
    for (const id of [session.id, crypto.randomUUID(), "not-a-uuid", ""]) {
      const response = await endDictation(sessionUser(other), id);
      expect(response.status).toBe(404);
    }
    expect((await rowOf(session.id)).status).toBe("started");
  });

  it("settles the user's earlier open sessions when the next one starts", async () => {
    const userId = await seedUser("dictation-stale");
    const { creditMarkupBps } = await readAppSettings();
    const dead = await startOk(userId);
    // A tab that died 20 minutes ago: charged the whole cap.
    await backdate(dead.id, 20 * 60_000);
    const second = await startOk(userId);
    const settledDead = await rowOf(dead.id);
    expect(settledDead.status).toBe("interrupted");
    expect(settledDead.latencyMs).toBe(DICTATION_MAX_SESSION_SECONDS * 1000);
    expect(settledDead.creditMicros).toBe(
      dictationReserve(creditMarkupBps).creditMicros,
    );

    // A second tab 45 seconds in: charged its 45 seconds.
    await backdate(second.id, 45_000);
    const third = await startOk(userId);
    const settledSecond = await rowOf(second.id);
    expect(settledSecond.status).toBe("interrupted");
    const seconds = (settledSecond.price as { billedSeconds: number })
      .billedSeconds;
    expect(seconds).toBeGreaterThanOrEqual(45);
    expect(seconds).toBeLessThan(50);
    expect(settledSecond.costNanoUsd).toBe(dictationCostNanoUsd(seconds));

    const open = (await dictationRows(userId)).filter(
      (row) => row.status === "started",
    );
    expect(open.map((row) => row.id)).toEqual([third.id]);
    // An interrupted session's end is still accepted and changes nothing.
    expect((await endDictation(sessionUser(userId), second.id)).status).toBe(
      204,
    );
    expect((await rowOf(second.id)).creditMicros).toBe(
      settledSecond.creditMicros,
    );
  });
});

describe("starting a session", () => {
  it("refuses a user with no credits left, but not an admin", async () => {
    const userId = await seedUser("dictation-broke");
    await db
      .insert(creditGrant)
      .values({ userId, kind: "signup", amountMicros: 0 });
    const { response, body } = await start(userId);
    expect(response.status).toBe(402);
    const error = dictationErrorSchema.parse(body);
    expect(error.error).toBe("out-of-credits");
    // A code and the name of a sentence, never the words (or a price).
    expect(error.reason).toBe("outOfCredits");
    expect(JSON.stringify(body)).not.toMatch(/\$|dollar|token|price/i);
    expect(await dictationRows(userId)).toHaveLength(0);

    const adminId = await seedUser("dictation-admin");
    await db
      .insert(creditGrant)
      .values({ userId: adminId, kind: "signup", amountMicros: 0 });
    const admin = await start(adminId, true);
    expect(admin.response.status).toBe(201);
    expect(await dictationRows(adminId)).toHaveLength(1);
  });

  it("limits how often a user starts sessions", async () => {
    const userId = await seedUser("dictation-rate");
    for (let index = 0; index < DICTATION_START_RATE_LIMIT.max; index++) {
      await startOk(userId);
    }
    const { response, body } = await start(userId);
    expect(response.status).toBe(429);
    const error = dictationErrorSchema.parse(body);
    expect(error.error).toBe("rate-limit");
    expect(error.retryAfter).toBeGreaterThan(0);
    expect(response.headers.get("retry-after")).toBe(String(error.retryAfter));
  });

  it("is refused while an admin has paused chat", async () => {
    const userId = await seedUser("dictation-paused");
    const { chatEnabled } = await readAppSettings();
    await db
      .insert(appSetting)
      .values({ id: true, chatEnabled: false })
      .onConflictDoUpdate({
        target: appSetting.id,
        set: { chatEnabled: false },
      });
    try {
      const { response, body } = await start(userId);
      expect(response.status).toBe(503);
      expect(dictationErrorSchema.parse(body).error).toBe("paused");
    } finally {
      await db
        .update(appSetting)
        .set({ chatEnabled })
        .where(eq(appSetting.id, true));
    }
    expect(await dictationRows(userId)).toHaveLength(0);
  });

  it("is unavailable without the mock and without a Soniox key", async () => {
    const userId = await seedUser("dictation-disabled");
    envOverrides.AI_MOCK = false;
    envOverrides.SONIOX_API_KEY = undefined;
    const { response, body } = await start(userId);
    expect(response.status).toBe(503);
    expect(dictationErrorSchema.parse(body).error).toBe("unavailable");
    expect(await dictationRows(userId)).toHaveLength(0);
  });

  it("mints a single-use key that names only the session", async () => {
    const userId = await seedUser("dictation-mint");
    envOverrides.AI_MOCK = false;
    envOverrides.SONIOX_API_KEY = "test-project-key";
    envOverrides.SONIOX_REGION = "eu";
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json(
        { api_key: "snx_temp_test", expires_at: "2026-12-15T00:01:00Z" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const session = await startOk(userId);
    expect(session).toEqual({
      id: session.id,
      mode: "soniox",
      maxSeconds: DICTATION_MAX_SESSION_SECONDS,
      url: "wss://stt-rt.eu.soniox.com/transcribe-websocket",
      apiKey: "snx_temp_test",
      model: "stt-rt-v6",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.eu.soniox.com/v1/auth/temporary-api-key");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer test-project-key",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      usage_type: "transcribe_websocket",
      expires_in_seconds: 60,
      single_use: true,
      max_session_duration_seconds: DICTATION_MAX_SESSION_SECONDS,
      client_reference_id: session.id,
    });
    expect((await rowOf(session.id)).status).toBe("started");
  });

  it("leaves no row and no charge when Soniox refuses or cannot be reached", async () => {
    const userId = await seedUser("dictation-mint-fail");
    const before = await getCreditBalance(userId);
    envOverrides.AI_MOCK = false;
    envOverrides.SONIOX_API_KEY = "test-project-key";
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({ message: "Invalid API key" }, { status: 401 }),
        ),
      );
      const refused = await start(userId);
      expect(refused.response.status).toBe(503);
      expect(dictationErrorSchema.parse(refused.body).error).toBe(
        "unavailable",
      );

      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new TypeError("fetch failed");
        }),
      );
      const unreachable = await start(userId);
      expect(unreachable.response.status).toBe(503);

      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining("Soniox refused a temporary key: 401"),
        // What Soniox answered: on the console only.
        expect.any(String),
      );
      for (const [line] of errors.mock.calls) {
        expect(String(line)).not.toContain("test-project-key");
      }
    } finally {
      errors.mockRestore();
    }
    expect(await dictationRows(userId)).toHaveLength(0);
    expect((await getCreditBalance(userId)).remainingMicros).toBe(
      before.remainingMicros,
    );
  });
});

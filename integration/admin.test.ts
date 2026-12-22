import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import {
  adminEvent,
  admin as adminTable,
  appSetting,
  userBan,
  userLimit,
} from "@/db/schema/admin";
import { session, user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import * as actions from "@/lib/admin/actions";
import { isUserBanned, readAppSettings } from "@/lib/admin/enforcement";
import { listAdminEventActors, listAdminEvents } from "@/lib/admin/events";
import {
  parseAdminEventFilters,
  parseAdminUserDetail,
  parseAdminUserFilters,
} from "@/lib/admin/filters";
import { getAdminOverview } from "@/lib/admin/overview";
import { getAdminRevenue, getRevenueHeadline } from "@/lib/admin/revenue";
import { getAppSettings } from "@/lib/admin/settings";
import { getAdminUsage } from "@/lib/admin/usage";
import { getAdminUser } from "@/lib/admin/user-detail";
import { listAdminUsers } from "@/lib/admin/users";
import { spendCapReached } from "@/lib/ai/chat/chat-store";
import { loadChat } from "@/lib/ai/chat/data";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import { waitForActiveRun, waitForRun } from "@/lib/ai/chat/usage-store";
import { DAILY_SPEND_CAP_NANO_USD, utcDayStart } from "@/lib/ai/limits";
import { confirmPassword } from "@/lib/auth/actions";
import { getAuth } from "@/lib/auth/auth";
import {
  type AdminContext,
  getCurrentUser,
  NotAdminError,
  requireAdminApi,
  type SessionUser,
} from "@/lib/auth/session";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  linkFrom,
  signUp,
  strongPassword,
  totp,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));
// Route handlers call `connection()`, which needs a Next.js request scope.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * The admin system against the real database and the real auth routes:
 * the CLI grant, the admin predicate, every admin function and action
 * refusing everyone but a full admin, bans at every sign-in path, the
 * per-user spend cap, the app switches, and the audit trail.
 */

const run$ = promisify(execFile);

/** `pnpm admin:<command>`, the way an operator runs it. */
async function cli(...args: string[]) {
  try {
    const { stdout, stderr } = await run$(process.execPath, [
      "scripts/admin.mts",
      ...args,
    ]);
    return { code: 0, out: stdout + stderr };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failed.code ?? 1,
      out: `${failed.stdout ?? ""}${failed.stderr ?? ""}`,
    };
  }
}

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

async function enableTwoFactor(account: Account): Promise<string> {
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
  return secret;
}

/** Make `next/headers` answer as this browser (from a public IP). */
function as(account: { browser: Browser } | null) {
  setRequestHeaders(
    account
      ? account.browser.headers({
          "x-app-peer-ip": "203.0.113.7",
          "user-agent": "admin-itest",
        })
      : new Headers(),
  );
}

async function signInWithPassword(email: string, password: string) {
  const browser = new Browser();
  const response = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  return {
    browser,
    status: response.status,
    body: (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      twoFactorRedirect?: boolean;
    } | null,
  };
}

let full: Account & { secret: string };
let noTwoFactor: Account;
let normal: Account;
let other: Account;
let fullAdmin: AdminContext;

const SETTINGS_BEFORE = { signupsEnabled: true, chatEnabled: true };

beforeAll(async () => {
  await clearRateLimits();
  const existing = await readAppSettings();
  SETTINGS_BEFORE.signupsEnabled = existing.signupsEnabled;
  SETTINGS_BEFORE.chatEnabled = existing.chatEnabled;
  const made = await createVerifiedUser("admin-full");
  await clearRateLimits();
  full = { ...made, secret: await enableTwoFactor(made) };
  noTwoFactor = await createVerifiedUser("admin-no2fa");
  await clearRateLimits();
  normal = await createVerifiedUser("normal");
  await clearRateLimits();
  other = await createVerifiedUser("other");
  await clearRateLimits();
  expect((await cli("grant", full.email)).code).toBe(0);
  expect((await cli("grant", noTwoFactor.email)).code).toBe(0);
  as(full);
  await unlockAdmin(full.id);
  fullAdmin = await requireAdminApi();
});

afterAll(async () => {
  // Leave the switches as they were (a dev server may share the database).
  await db
    .insert(appSetting)
    .values({ id: true, ...SETTINGS_BEFORE })
    .onConflictDoUpdate({ target: appSetting.id, set: SETTINGS_BEFORE });
  await db
    .delete(adminEvent)
    .where(like(adminEvent.targetEmail, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("the CLI", () => {
  it("grants only verified, unbanned, existing accounts and records it", async () => {
    expect((await cli("grant", "nobody-here@itest.example.com")).out).toMatch(
      /No account/,
    );
    // An unverified account (signed up, never confirmed).
    const email = uniqueEmail("unverified");
    await signUp(new Browser(), {
      name: "Unverified",
      email,
      password: strongPassword(),
    });
    const unverified = await cli("grant", email);
    expect(unverified.code).toBe(1);
    expect(unverified.out).toMatch(/not verified/);

    const banned = await createVerifiedUser("cli-banned");
    await clearRateLimits();
    await db
      .insert(userBan)
      .values({ userId: banned.id, reason: "test", expiresAt: null });
    const refused = await cli("grant", banned.email);
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/banned/);
    expect(
      await db
        .select()
        .from(adminTable)
        .where(eq(adminTable.userId, banned.id)),
    ).toEqual([]);

    const again = await cli("grant", full.email);
    expect(again.out).toMatch(/already an admin/);

    const listed = await cli("list");
    expect(listed.out).toContain(full.email);
    expect(listed.out).toMatch(
      new RegExp(`${noTwoFactor.email}.*two-step verification off`),
    );

    const events = await db
      .select()
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.targetUserId, full.id),
          eq(adminEvent.action, "admin.grant"),
        ),
      );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorLabel: "cli", actorUserId: null });
  });

  it("revokes, signs the account out, and records it", async () => {
    const temp = await createVerifiedUser("cli-revoke");
    await clearRateLimits();
    expect((await cli("grant", temp.email)).code).toBe(0);
    const revoked = await cli("revoke", temp.email);
    expect(revoked.code).toBe(0);
    expect(revoked.out).toMatch(/signed them out of 1 session/);
    expect(
      await db.select().from(session).where(eq(session.userId, temp.id)),
    ).toEqual([]);
    expect(
      await db.select().from(adminTable).where(eq(adminTable.userId, temp.id)),
    ).toEqual([]);
    const [event] = await db
      .select()
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.targetUserId, temp.id),
          eq(adminEvent.action, "admin.revoke"),
        ),
      );
    expect(event?.details).toMatchObject({ sessionsRevoked: 1 });
    expect((await cli("revoke", temp.email)).code).toBe(1);
  });
});

describe("the admin predicate", () => {
  it("is true only for a granted, verified, unbanned account with two-factor", async () => {
    as(full);
    expect(await getCurrentUser()).toMatchObject({
      isAdmin: true,
      adminNeedsTwoFactor: false,
    });
    as(noTwoFactor);
    expect(await getCurrentUser()).toMatchObject({
      isAdmin: false,
      adminNeedsTwoFactor: true,
    });
    as(normal);
    expect(await getCurrentUser()).toMatchObject({
      isAdmin: false,
      adminNeedsTwoFactor: false,
    });
  });

  it("follows the database on every request", async () => {
    as(full);
    await db
      .update(user)
      .set({ emailVerified: false })
      .where(eq(user.id, full.id));
    try {
      expect((await getCurrentUser())?.isAdmin).toBe(false);
      await expect(requireAdminApi()).rejects.toBeInstanceOf(NotAdminError);
    } finally {
      await db
        .update(user)
        .set({ emailVerified: true })
        .where(eq(user.id, full.id));
    }
    expect((await getCurrentUser())?.isAdmin).toBe(true);
  });
});

/** Every admin entry point, called as whoever `as()` set. */
async function everyAdminCall(target: string) {
  const results: Record<string, unknown> = {};
  results.requireAdminApi = await requireAdminApi().catch((error) => error);
  results.ban = await actions.banUser({ userId: target, reason: "x" });
  results.unban = await actions.unbanUser({ userId: target });
  results.revoke = await actions.revokeUserSessions({ userId: target });
  results.cap = await actions.setUserSpendCap({ userId: target, capUsd: 1 });
  results.signups = await actions.setSignupsEnabled({ enabled: false });
  results.chat = await actions.setChatEnabled({ enabled: false });
  const { GET: usersRoute } = await import("@/app/api/admin/users/route");
  results.usersRoute = (
    await usersRoute(new Request(`${BASE}/api/admin/users`), {})
  ).status;
  const { GET: traceRoute } = await import(
    "@/app/api/chats/messages/[messageId]/trace/route"
  );
  results.traceRoute = (
    await traceRoute(new Request(`${BASE}/api/chats/messages/x/trace`), {
      params: Promise.resolve({ messageId: crypto.randomUUID() }),
    })
  ).status;
  return results;
}

/**
 * `signedOut`: no session at all (anonymous, or a banned user signed out):
 * the trace route, a chat route, answers 401 like every other one.
 */
function expectRefused(
  results: Record<string, unknown>,
  { signedOut = false } = {},
) {
  expect(results.requireAdminApi).toBeInstanceOf(NotAdminError);
  for (const key of ["ban", "unban", "revoke", "cap", "signups", "chat"]) {
    expect(results[key], key).toEqual({
      ok: false,
      status: 404,
      error: "Not found.",
    });
  }
  expect(results.usersRoute).toBe(404);
  expect(results.traceRoute).toBe(signedOut ? 401 : 404);
}

describe("everyone but a full admin is refused", () => {
  it("refuses anonymous visitors", async () => {
    as(null);
    expectRefused(await everyAdminCall(other.id), { signedOut: true });
  });

  it("refuses a normal user", async () => {
    as(normal);
    expectRefused(await everyAdminCall(other.id));
  });

  it("refuses a granted admin without two-factor", async () => {
    as(noTwoFactor);
    expectRefused(await everyAdminCall(other.id));
  });

  it("refuses an admin whose email is no longer verified", async () => {
    await db
      .update(user)
      .set({ emailVerified: false })
      .where(eq(user.id, full.id));
    try {
      as(full);
      expectRefused(await everyAdminCall(other.id));
    } finally {
      await db
        .update(user)
        .set({ emailVerified: true })
        .where(eq(user.id, full.id));
    }
  });

  it("refuses a banned admin (signed out)", async () => {
    const banned = await createVerifiedUser("admin-banned");
    await clearRateLimits();
    await enableTwoFactor(banned);
    expect((await cli("grant", banned.email)).code).toBe(0);
    as(banned);
    expect((await getCurrentUser())?.isAdmin).toBe(true);
    // Admins cannot ban admins; a ban row added another way still applies.
    await db.insert(userBan).values({ userId: banned.id, reason: "test" });
    expect(await getCurrentUser()).toBeNull();
    expectRefused(await everyAdminCall(other.id), { signedOut: true });
  });

  it("does not accept a hand-made admin context", async () => {
    const forged = {
      user: { ...(await getUser(normal)), isAdmin: true },
      session: {
        id: "x",
        createdAt: new Date(),
        expiresAt: new Date(),
        reauthenticatedAt: null,
      },
    } as unknown as AdminContext;
    const filters = parseAdminUserFilters({});
    await expect(listAdminUsers(forged, filters)).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(getAdminOverview(forged, "7d")).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(
      getAdminUser(forged, other.id, parseAdminUserDetail({})),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(getAdminUsage(forged, "7d")).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(
      getAdminRevenue(forged, { preset: "12m" }),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(getRevenueHeadline(forged)).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(
      listAdminEvents(forged, parseAdminEventFilters({})),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(getAppSettings(forged)).rejects.toBeInstanceOf(NotAdminError);
    await expect(listAdminEventActors(forged)).rejects.toBeInstanceOf(
      NotAdminError,
    );
    // A real context copied is not the real one either.
    const copy = { ...fullAdmin } as AdminContext;
    await expect(getAppSettings(copy)).rejects.toBeInstanceOf(NotAdminError);
  });
});

async function getUser(account: Account): Promise<SessionUser> {
  as(account);
  const current = await getCurrentUser();
  if (!current) {
    throw new Error("not signed in");
  }
  return current;
}

describe("a full admin", () => {
  it("reads the overview, users, one user, usage, the audit log and settings", async () => {
    as(full);
    const admin = await requireAdminApi();
    const overview = await getAdminOverview(admin, "30d");
    expect(overview.users.total).toBeGreaterThanOrEqual(4);
    expect(overview.users.admins).toBeGreaterThanOrEqual(2);
    expect(overview.series).toHaveLength(30);
    expect(overview.newUsers.today.current).toBeGreaterThanOrEqual(4);

    const list = await listAdminUsers(
      admin,
      parseAdminUserFilters({ q: "itest-normal", role: "user" }),
    );
    expect(list.rows.map((row) => row.id)).toContain(normal.id);
    expect(list.rows.every((row) => !row.admin)).toBe(true);
    const admins = await listAdminUsers(
      admin,
      parseAdminUserFilters({
        q: "itest-admin",
        role: "admin",
        twoFactor: "on",
      }),
    );
    expect(admins.rows.map((row) => row.id)).toContain(full.id);
    expect(admins.rows.map((row) => row.id)).not.toContain(noTwoFactor.id);

    const detail = await getAdminUser(
      admin,
      normal.id,
      parseAdminUserDetail({}),
    );
    expect(detail?.user.email).toBe(normal.email);
    expect(detail?.sessions.active).toBeGreaterThanOrEqual(1);
    // Every live session, newest first, with no token or id in it.
    expect(detail?.sessions.list).toHaveLength(detail?.sessions.active ?? -1);
    expect(Object.keys(detail?.sessions.list[0] ?? {}).sort()).toEqual([
      "createdAt",
      "expiresAt",
      "ipAddress",
      "lastActiveAt",
      "userAgent",
    ]);
    expect(detail?.sessions.latest?.lastActiveAt).toEqual(
      detail?.sessions.list[0]?.lastActiveAt,
    );
    expect(detail?.authEvents.rows.some((row) => row.type === "sign_in")).toBe(
      true,
    );
    expect(
      await getAdminUser(admin, crypto.randomUUID(), parseAdminUserDetail({})),
    ).toBeNull();
    expect(
      await getAdminUser(admin, "not-a-uuid", parseAdminUserDetail({})),
    ).toBeNull();

    const usage = await getAdminUsage(admin, "7d");
    expect(usage.today.capNanoUsd).toBeGreaterThan(DAILY_SPEND_CAP_NANO_USD);

    const settings = await getAppSettings(admin);
    expect(settings.chatPauseAppliesToAdmins).toBe(true);
  });

  it("searches names and emails literally (LIKE wildcards are text)", async () => {
    as(full);
    await db
      .update(user)
      .set({ name: "Percent 100%_literal" })
      .where(eq(user.id, other.id));
    const hit = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "100%_lit" }),
    );
    expect(hit.rows.map((row) => row.id)).toEqual([other.id]);
    const wildcard = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "%" }),
    );
    expect(wildcard.rows.map((row) => row.id)).toEqual([other.id]);
    const underscore = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "Percent_100" }),
    );
    expect(underscore.total).toBe(0);
  });

  it("sorts and filters by usage over a period", async () => {
    as(full);
    await seedSpend(other.id, 3 * 1e9, new Date());
    const bySpend = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "itest-", sort: "spend", period: "today" }),
    );
    expect(bySpend.rows[0]?.id).toBe(other.id);
    expect(bySpend.rows[0]?.spendNanoUsd).toBe(3 * 1e9);
    expect(bySpend.rows[0]?.spendTodayNanoUsd).toBe(3 * 1e9);
    expect(bySpend.rows[0]?.turns).toBe(1);
    const min = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "itest-", spendMin: "2", period: "7d" }),
    );
    expect(min.rows.map((row) => row.id)).toEqual([other.id]);
    const never = await listAdminUsers(
      fullAdmin,
      parseAdminUserFilters({ q: "itest-", neverActive: "1" }),
    );
    expect(never.rows.map((row) => row.id)).not.toContain(other.id);
    expect(never.rows.map((row) => row.id)).toContain(normal.id);
  });
});

/** One run with one billed call for `userId` at `at`. */
async function seedSpend(userId: string, costNanoUsd: number, at: Date) {
  const chatId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const runId = `wrun_test_${crypto.randomUUID()}`;
  await db
    .insert(chat)
    .values({ id: chatId, userId, modelId: "m", effort: "medium" });
  await db.insert(message).values({
    id: messageId,
    chatId,
    role: "assistant",
    parts: [{ type: "text", text: "secret answer text" }],
    metadata: {
      usage: {
        totalTokens: 10,
        costNanoUsd,
        contextTokens: 7,
        creditMicros: 3,
        model: "claude-opus-5-6",
      },
    },
    status: "completed",
  });
  await db.insert(run).values({
    id: runId,
    chatId,
    userId,
    assistantMessageId: messageId,
    trigger: "submit",
    requestedModelId: "m",
    effort: "medium",
    status: "completed",
    startedAt: at,
  });
  await db
    .update(chat)
    .set({ selectedLeafId: messageId })
    .where(eq(chat.id, chatId));
  await db.insert(modelCall).values({
    runId,
    userId,
    callKey: `${runId}:s:1`,
    stepId: "s",
    attempt: 1,
    requestedModelId: "m",
    servedModelId: "m",
    totalTokens: 10,
    costNanoUsd,
    startedAt: at,
    createdAt: at,
  });
  return { chatId, messageId, runId };
}

describe("actions", () => {
  it("need a fresh session (sudo), then work after the password", async () => {
    as(full);
    const old = new Date(Date.now() - 60 * 60 * 1000);
    await db
      .update(session)
      .set({ createdAt: old, reauthenticatedAt: null })
      .where(eq(session.userId, full.id));
    const stale = await actions.setUserSpendCap({
      userId: other.id,
      capUsd: 5,
    });
    expect(stale).toEqual({
      ok: false,
      status: 403,
      code: "reauthenticate",
      error: "Confirm your password to continue.",
    });
    expect(
      await db.select().from(userLimit).where(eq(userLimit.userId, other.id)),
    ).toEqual([]);
    const confirmed = await confirmPassword({ password: full.password });
    expect(confirmed.ok).toBe(true);
    const fresh = await actions.setUserSpendCap({
      userId: other.id,
      capUsd: 5,
    });
    expect(fresh).toEqual({ ok: true, data: { capNanoUsd: 5_000_000_000 } });
  });

  it("validate their input", async () => {
    as(full);
    expect(
      await actions.banUser({ userId: other.id, reason: "" }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await actions.setUserSpendCap({ userId: other.id, capUsd: -1 }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await actions.banUser({
        userId: other.id,
        reason: "x",
        expiresAt: "2001-01-01T00:00:00Z",
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await actions.unbanUser({ userId: crypto.randomUUID() }),
    ).toMatchObject({ ok: false, status: 404 });
  });

  it("never target an admin or the acting admin", async () => {
    as(full);
    const before = await db
      .select({ n: sql<number>`count(*)` })
      .from(adminEvent);
    for (const target of [full.id, noTwoFactor.id]) {
      for (const result of [
        await actions.banUser({ userId: target, reason: "x" }),
        await actions.unbanUser({ userId: target }),
        await actions.revokeUserSessions({ userId: target }),
        await actions.setUserSpendCap({ userId: target, capUsd: 0 }),
      ]) {
        expect(result.ok).toBe(false);
        expect([400, 403]).toContain(result.ok ? 0 : result.status);
      }
    }
    expect(await isUserBanned(noTwoFactor.id)).toBe(false);
    expect(
      await db.select().from(session).where(eq(session.userId, noTwoFactor.id)),
    ).not.toEqual([]);
    const after = await db
      .select({ n: sql<number>`count(*)` })
      .from(adminEvent);
    expect(Number(after[0]?.n)).toBe(Number(before[0]?.n));
  });

  it("revoke a user's sessions, with an audit row", async () => {
    as(full);
    const result = await actions.revokeUserSessions({ userId: other.id });
    expect(result).toEqual({ ok: true, data: { sessionsRevoked: 1 } });
    as(other);
    expect(await getCurrentUser()).toBeNull();
    const [event] = await db
      .select()
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.targetUserId, other.id),
          eq(adminEvent.action, "user.revoke_sessions"),
        ),
      );
    expect(event).toMatchObject({
      actorUserId: full.id,
      actorLabel: full.email,
      targetEmail: other.email,
      ip: "203.0.113.7",
      userAgent: "admin-itest",
      details: { sessionsRevoked: 1 },
    });
    // The acting admin and the CLI (it granted them) are audit actors.
    const actors = await listAdminEventActors(fullAdmin);
    expect(actors[0]).toEqual({ value: full.id, label: full.email });
    expect(actors).toContainEqual({ value: "cli", label: "cli" });
    expect(new Set(actors.map((actor) => actor.value)).size).toBe(
      actors.length,
    );
  });
});

describe("bans", () => {
  let target: Account & { secret: string };

  beforeAll(async () => {
    const made = await createVerifiedUser("ban-target");
    await clearRateLimits();
    target = { ...made, secret: await enableTwoFactor(made) };
  });

  it("sign the user out and block every way back in", async () => {
    // A second factor half done before the ban: password accepted, code pending.
    await clearRateLimits();
    const pending = await signInWithPassword(target.email, target.password);
    expect(pending.body?.twoFactorRedirect).toBe(true);

    as(full);
    const banned = await actions.banUser({
      userId: target.id,
      reason: "spam",
    });
    expect(banned).toEqual({
      ok: true,
      data: { sessionsRevoked: 1, turnsStopped: 0 },
    });
    as(target);
    expect(await getCurrentUser()).toBeNull();

    // Completing the second factor creates no session.
    const code = await authFetch(pending.browser, "/two-factor/verify-totp", {
      body: { code: totp(target.secret) },
    });
    expect(code.status).toBe(403);
    expect(((await code.json()) as { code: string }).code).toBe(
      "ACCOUNT_SUSPENDED",
    );
    expect(pending.browser.hasSession()).toBe(false);

    // The right password says "suspended"; a wrong one says nothing more.
    await clearRateLimits();
    const right = await signInWithPassword(target.email, target.password);
    expect(right.status).toBe(403);
    expect(right.body?.code).toBe("ACCOUNT_SUSPENDED");
    expect(right.browser.hasSession()).toBe(false);
    const wrong = await signInWithPassword(target.email, "wrong password 123");
    expect(wrong.status).toBe(401);
    expect(wrong.body?.code).toBe("INVALID_EMAIL_OR_PASSWORD");

    // Any other way of creating a session (passkey, Google, an email link)
    // goes through the same adapter call, and is refused there.
    const context = await getAuth().$context;
    await expect(
      context.internalAdapter.createSession(target.id),
    ).rejects.toMatchObject({ body: { code: "ACCOUNT_SUSPENDED" } });
    expect(
      await db.select().from(session).where(eq(session.userId, target.id)),
    ).toEqual([]);

    // A password reset works, and still does not sign in.
    await clearRateLimits();
    const started = Date.now();
    await authFetch(new Browser(), "/request-password-reset", {
      body: { email: target.email, redirectTo: "/reset-password" },
      headers: { "x-captcha-response": CAPTCHA },
    });
    const mail = await waitForEmail(target.email, /Reset your .*password/, {
      after: started - 1000,
    });
    const link = linkFrom(mail.text, "/reset-password");
    const token =
      link.searchParams.get("token") ?? link.pathname.split("/").at(-1);
    const newPassword = strongPassword();
    const reset = await authFetch(new Browser(), "/reset-password", {
      body: { newPassword, token },
    });
    expect(reset.status).toBe(200);
    await clearRateLimits();
    const afterReset = await signInWithPassword(target.email, newPassword);
    expect(afterReset.status).toBe(403);
    target.password = newPassword;
  });

  it("refuse new turns and stop a run in flight from calling the model", async () => {
    const owner = (
      await db.select().from(user).where(eq(user.id, target.id))
    )[0];
    const sessionUser = {
      id: target.id,
      name: owner?.name ?? "",
      email: target.email,
      image: null,
      emailVerified: true,
      twoFactorEnabled: true,
      createdAt: owner?.createdAt ?? new Date(),
      isAdmin: false,
      adminNeedsTwoFactor: false,
    } satisfies SessionUser;
    const refused = await startChatTurn(chatRequest(), sessionUser);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      error: { code: "account-suspended" },
    });
    const seeded = await seedSpend(target.id, 0, new Date());
    await expect(waitForActiveRun(seeded.runId)).rejects.toThrow(/suspended/);
    // Saving the end of the turn is still allowed.
    await expect(waitForRun(seeded.runId)).resolves.toMatchObject({
      userId: target.id,
    });
  });

  it("end on their own when they expire, and when lifted", async () => {
    await db
      .update(userBan)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(userBan.userId, target.id));
    expect(await isUserBanned(target.id)).toBe(false);
    await clearRateLimits();
    const back = await signInWithPassword(target.email, target.password);
    expect(back.body?.twoFactorRedirect).toBe(true);

    as(full);
    expect(
      await actions.banUser({
        userId: target.id,
        reason: "again",
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    ).toMatchObject({ ok: true });
    expect(await isUserBanned(target.id)).toBe(true);
    expect(await actions.unbanUser({ userId: target.id })).toEqual({
      ok: true,
      data: { wasBanned: true },
    });
    expect(await isUserBanned(target.id)).toBe(false);
    await clearRateLimits();
    const unbanned = await signInWithPassword(target.email, target.password);
    expect(unbanned.body?.twoFactorRedirect).toBe(true);

    const trail = await db
      .select({ action: adminEvent.action, details: adminEvent.details })
      .from(adminEvent)
      .where(eq(adminEvent.targetUserId, target.id))
      .orderBy(adminEvent.createdAt);
    expect(trail.map((row) => row.action)).toEqual([
      "user.ban",
      "user.ban",
      "user.unban",
    ]);
    expect(trail[0]?.details).toMatchObject({ reason: "spam" });
  });
});

/**
 * Better Auth's own sign-up endpoint (not reachable over HTTP: the auth
 * route's allow-list sends sign-ups through `/api/sign-up`), called the
 * way that route calls it.
 */
function betterAuthSignUp(body: Record<string, unknown>): Promise<Response> {
  return getAuth().handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-captcha-response": CAPTCHA,
      },
      body: JSON.stringify(body),
    }),
  );
}

function chatRequest(): Request {
  const body = JSON.stringify({
    id: crypto.randomUUID(),
    trigger: "submit-message",
    message: {
      id: crypto.randomUUID(),
      role: "user",
      parts: [{ type: "text", text: "hello" }],
    },
  });
  return new Request(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

describe("the per-user spend cap", () => {
  it("replaces the default cap, 0 blocks, clearing restores the default", async () => {
    const spender = await createVerifiedUser("cap");
    await clearRateLimits();
    // A day long past, so no server sharing this database is affected.
    const day = new Date(Date.UTC(2003, 4, 5, 12));
    await seedSpend(spender.id, DAILY_SPEND_CAP_NANO_USD + 1e9, day);
    expect((await spendCapReached(spender.id, day))?.scope).toBe("user");
    as(full);
    expect(
      await actions.setUserSpendCap({ userId: spender.id, capUsd: 50 }),
    ).toMatchObject({ ok: true });
    expect(await spendCapReached(spender.id, day)).toBeNull();
    expect(
      await actions.setUserSpendCap({ userId: spender.id, capUsd: 0 }),
    ).toMatchObject({ ok: true });
    const quiet = new Date(Date.UTC(2003, 4, 6, 12));
    expect((await spendCapReached(spender.id, quiet))?.scope).toBe("user");
    expect(
      await actions.setUserSpendCap({ userId: spender.id, capUsd: null }),
    ).toMatchObject({ ok: true });
    expect(
      await db.select().from(userLimit).where(eq(userLimit.userId, spender.id)),
    ).toEqual([]);
    expect(await spendCapReached(spender.id, quiet)).toBeNull();
    expect((await spendCapReached(spender.id, day))?.scope).toBe("user");
    const events = await db
      .select({ details: adminEvent.details })
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.targetUserId, spender.id),
          eq(adminEvent.action, "user.spend_cap"),
        ),
      )
      .orderBy(adminEvent.createdAt);
    expect(events.map((row) => row.details)).toEqual([
      { previousCapNanoUsd: null, capNanoUsd: 50_000_000_000 },
      { previousCapNanoUsd: 50_000_000_000, capNanoUsd: 0 },
      { previousCapNanoUsd: 0, capNanoUsd: null },
    ]);
    expect(utcDayStart(day).getTime()).toBeLessThan(Date.now());
  });
});

describe("app switches", () => {
  it("closed sign-ups refuse every way of creating an account", async () => {
    as(full);
    expect(await actions.setSignupsEnabled({ enabled: false })).toEqual({
      ok: true,
      data: { enabled: false },
    });
    try {
      await clearRateLimits();
      const email = uniqueEmail("closed");
      const viaRoute = await signUp(new Browser(), {
        name: "Closed",
        email,
        password: strongPassword(),
      });
      expect(viaRoute.status).toBe(403);
      expect(await viaRoute.json()).toMatchObject({ error: "signups_closed" });
      const direct = await betterAuthSignUp({
        name: "Closed",
        email,
        password: strongPassword(),
      });
      expect(direct.status).toBe(403);
      expect(((await direct.json()) as { code: string }).code).toBe(
        "SIGNUPS_CLOSED",
      );
      // A first Google sign-in creates the user through the same hook.
      const context = await getAuth().$context;
      await expect(
        context.internalAdapter.createUser(
          {
            name: "Social",
            email: uniqueEmail("social"),
            emailVerified: true,
          },
          { method: "oauth" },
        ),
      ).rejects.toMatchObject({ body: { code: "SIGNUPS_CLOSED" } });
      expect(await db.select().from(user).where(eq(user.email, email))).toEqual(
        [],
      );
    } finally {
      expect(await actions.setSignupsEnabled({ enabled: true })).toMatchObject({
        ok: true,
      });
    }
    expect((await readAppSettings()).signupsEnabled).toBe(true);
  });

  it("paused chat refuses new turns for everyone, admins included", async () => {
    as(full);
    expect(await actions.setChatEnabled({ enabled: false })).toMatchObject({
      ok: true,
    });
    try {
      for (const account of [normal, full]) {
        const response = await startChatTurn(
          chatRequest(),
          await getUser(account),
        );
        expect(response.status).toBe(503);
        expect(await response.json()).toMatchObject({
          error: { code: "chat-paused", kind: "paused" },
        });
      }
    } finally {
      as(full);
      await actions.setChatEnabled({ enabled: true });
    }
    const events = await db
      .select({ action: adminEvent.action, details: adminEvent.details })
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.actorUserId, full.id),
          inArray(adminEvent.action, [
            "settings.chat_enabled",
            "settings.signups_enabled",
          ]),
        ),
      )
      .orderBy(adminEvent.createdAt);
    expect(events).toEqual([
      {
        action: "settings.signups_enabled",
        details: { previous: true, enabled: false },
      },
      {
        action: "settings.signups_enabled",
        details: { previous: false, enabled: true },
      },
      {
        action: "settings.chat_enabled",
        details: { previous: true, enabled: false },
      },
      {
        action: "settings.chat_enabled",
        details: { previous: false, enabled: true },
      },
    ]);
  });
});

describe("no way to become an admin over HTTP", () => {
  it("ignores role and admin fields in sign-up and profile updates", async () => {
    await clearRateLimits();
    const email = uniqueEmail("escalate");
    const password = strongPassword();
    const response = await betterAuthSignUp({
      name: "Escalate",
      email,
      password,
      role: "admin",
      isAdmin: true,
      admin: true,
      roles: ["admin"],
      emailVerified: true,
      twoFactorEnabled: true,
      banned: false,
    });
    expect(response.status).toBe(200);
    const [created] = await db.select().from(user).where(eq(user.email, email));
    expect(created?.emailVerified).toBe(false);
    expect(created?.twoFactorEnabled).toBe(false);
    expect(
      await db
        .select()
        .from(adminTable)
        .where(eq(adminTable.userId, created?.id ?? crypto.randomUUID())),
    ).toEqual([]);

    const before = await db.select().from(user).where(eq(user.id, normal.id));
    for (const body of [
      { role: "admin" },
      { isAdmin: true },
      { admin: true },
      { twoFactorEnabled: true, emailVerified: true },
    ]) {
      await authFetch(normal.browser, "/update-user", { body });
    }
    const after = await db.select().from(user).where(eq(user.id, normal.id));
    expect(after[0]?.twoFactorEnabled).toBe(before[0]?.twoFactorEnabled);
    expect(after[0]?.emailVerified).toBe(true);
    expect(
      await db
        .select()
        .from(adminTable)
        .where(eq(adminTable.userId, normal.id)),
    ).toEqual([]);
    as(normal);
    expect((await getCurrentUser())?.isAdmin).toBe(false);
    // Better Auth's admin plugin endpoints do not exist here.
    for (const path of [
      "/admin/set-role",
      "/admin/impersonate-user",
      "/admin/ban-user",
    ]) {
      const answer = await authFetch(normal.browser, path, {
        body: { userId: normal.id, role: "admin" },
      });
      expect(answer.status, path).toBe(404);
    }
  });
});

describe("usage stays with admins", () => {
  it("loads a chat without usage for its owner, with it for an admin's own", async () => {
    const seeded = await seedSpend(
      normal.id,
      5,
      new Date(Date.UTC(2003, 1, 1)),
    );
    const loaded = await loadChat(normal.id, seeded.chatId, {
      showUsage: false,
    });
    // Credits and the context as a percentage; no tokens or cost.
    const visible = {
      usage: { creditMicros: 3, contextPercent: 1, model: "claude-opus-5-6" },
    };
    expect(loaded?.uiMessages[0]?.metadata).toEqual(visible);
    expect(loaded?.messages[0]?.message.metadata).toEqual(visible);
    expect(loaded?.uiMessages[0]?.parts).toEqual([
      { type: "text", text: "secret answer text" },
    ]);
    const asAdmin = await loadChat(normal.id, seeded.chatId, {
      showUsage: true,
    });
    expect(asAdmin?.uiMessages[0]?.metadata).toMatchObject({
      usage: { costNanoUsd: 5 },
    });

    const { GET } = await import("@/app/api/chats/[chatId]/route");
    as(normal);
    const json = await (
      await GET(new Request(`${BASE}/api/chats/${seeded.chatId}`), {
        params: Promise.resolve({ chatId: seeded.chatId }),
      })
    ).text();
    expect(json).not.toMatch(/costNanoUsd|totalTokens|contextTokens/);
    expect(json).toContain('"contextPercent":1');
  });

  it("never returns another user's content to an admin", async () => {
    as(full);
    const detail = await getAdminUser(
      fullAdmin,
      normal.id,
      parseAdminUserDetail({}),
    );
    const text = JSON.stringify(detail);
    expect(text).not.toContain("secret answer text");
    expect(text).not.toContain("Trip");
    expect(detail?.runs.rows.length).toBeGreaterThan(0);
  });
});

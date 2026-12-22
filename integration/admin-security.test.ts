import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import {
  adminEvent,
  adminVerification,
  userBan,
  userLimit,
} from "@/db/schema/admin";
import { passkey, session, user } from "@/db/schema/auth";
import * as actions from "@/lib/admin/actions";
import { confirmPassword } from "@/lib/auth/actions";
import {
  confirmAdminEnrolment,
  finishAdminVerification,
  startAdminVerification,
} from "@/lib/auth/admin-verification-actions";
import {
  AdminVerificationRequiredError,
  requireAdminApi,
} from "@/lib/auth/session";
import { passAdminCheck, RP_ID, unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";
import { SoftAuthenticator } from "./soft-authenticator";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

/*
 * Regression tests for the admin security review: passkeys need user
 * verification and cannot mint sessions, admin sudo is the password and
 * nothing else, a banned user's session is refused everywhere in Better
 * Auth and cannot outlive the ban (the sign-in race), and admin and user
 * server actions need the app's own Origin.
 */

const run$ = promisify(execFile);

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

/** Make `next/headers` answer as this browser, with these overrides. */
function as(browser: Browser | null, init: Record<string, string> = {}) {
  setRequestHeaders(
    browser
      ? browser.headers({
          "x-app-peer-ip": "203.0.113.9",
          "user-agent": "admin-security-itest",
          ...init,
        })
      : new Headers(),
  );
}

async function passwordSignIn(email: string, password: string) {
  const browser = new Browser();
  const response = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  return { browser, response };
}

/** Password, then the TOTP code: a brand-new admin session. */
async function adminSignIn(account: Account & { secret: string }) {
  await clearRateLimits();
  const { browser, response } = await passwordSignIn(
    account.email,
    account.password,
  );
  expect(
    ((await response.json()) as { twoFactorRedirect?: boolean })
      .twoFactorRedirect,
  ).toBe(true);
  const code = await authFetch(browser, "/two-factor/verify-totp", {
    body: { code: totp(account.secret) },
  });
  expect(code.status).toBe(200);
  expect(browser.hasSession()).toBe(true);
  return browser;
}

async function registerPasskey(
  browser: Browser,
  authenticator: SoftAuthenticator,
  options: { userVerified?: boolean; extra?: Record<string, unknown> } = {},
) {
  const generated = await authFetch(
    browser,
    "/passkey/generate-register-options",
  );
  expect(generated.status).toBe(200);
  const creation = (await generated.json()) as {
    challenge: string;
    authenticatorSelection?: { userVerification?: string };
  };
  const response = await authFetch(browser, "/passkey/verify-registration", {
    body: {
      response: authenticator.register(creation, {
        userVerified: options.userVerified ?? true,
      }),
      name: "itest key",
      ...options.extra,
    },
  });
  return { creation, response };
}

/**
 * An admin's first passkey needs the password and the two-factor code
 * proved on the session (`confirmAdminEnrolment`).
 */
async function enrol(browser: Browser, account: Account & { secret: string }) {
  as(browser);
  expect(
    await confirmAdminEnrolment({
      password: account.password,
      code: totp(account.secret),
    }),
  ).toEqual({ ok: true, data: null });
}

async function passkeySignIn(
  authenticator: SoftAuthenticator,
  { userVerified = true } = {},
) {
  const browser = new Browser();
  const generated = await authFetch(
    browser,
    "/passkey/generate-authenticate-options",
  );
  expect(generated.status).toBe(200);
  const request = (await generated.json()) as {
    challenge: string;
    userVerification?: string;
  };
  const response = await authFetch(browser, "/passkey/verify-authentication", {
    body: { response: authenticator.authenticate(request, { userVerified }) },
  });
  return { browser, request, response };
}

async function sessionsOf(userId: string) {
  return db.select().from(session).where(eq(session.userId, userId));
}

let admin: Account & { secret: string };
let target: Account;

beforeAll(async () => {
  await clearRateLimits();
  const made = await createVerifiedUser("sec-admin");
  await clearRateLimits();
  admin = { ...made, secret: await enableTwoFactor(made) };
  target = await createVerifiedUser("sec-target");
  await clearRateLimits();
  await run$(process.execPath, ["scripts/admin.mts", "grant", admin.email]);
});

afterAll(async () => {
  await db.delete(adminEvent).where(eq(adminEvent.actorUserId, admin.id));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("passkeys", () => {
  it("require user verification to register", async () => {
    const browser = await adminSignIn(admin);
    await enrol(browser, admin);
    const authenticator = new SoftAuthenticator(BASE, RP_ID);
    const refused = await registerPasskey(browser, authenticator, {
      userVerified: false,
    });
    // The browser is told to ask for the PIN or biometric...
    expect(refused.creation.authenticatorSelection?.userVerification).toBe(
      "required",
    );
    // ...and a response without the UV flag is refused anyway.
    expect(refused.response.status).toBe(400);
    expect(
      await db.select().from(passkey).where(eq(passkey.userId, admin.id)),
    ).toEqual([]);
  });

  it("refuse createSession on registration (no session minted)", async () => {
    const browser = await adminSignIn(admin);
    await enrol(browser, admin);
    const before = await sessionsOf(admin.id);
    const authenticator = new SoftAuthenticator(BASE, RP_ID);
    const { response } = await registerPasskey(browser, authenticator, {
      extra: { createSession: true },
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { code: string }).code).toBe(
      "CREATE_SESSION_DISABLED",
    );
    expect(await sessionsOf(admin.id)).toHaveLength(before.length);
    expect(
      await db.select().from(passkey).where(eq(passkey.userId, admin.id)),
    ).toEqual([]);
    // `false` is refused too: the field is not part of this app's API.
    const again = await registerPasskey(browser, authenticator, {
      extra: { createSession: false },
    });
    expect(again.response.status).toBe(400);
  });

  it("refuse a sign-in without user verification; a verified one is no password", async () => {
    const browser = await adminSignIn(admin);
    await enrol(browser, admin);
    const authenticator = new SoftAuthenticator(BASE, RP_ID);
    const registered = await registerPasskey(browser, authenticator);
    expect(registered.response.status).toBe(200);

    await clearRateLimits();
    const unverified = await passkeySignIn(authenticator, {
      userVerified: false,
    });
    expect(unverified.request.userVerification).toBe("required");
    expect(unverified.response.status).toBe(400);
    expect(unverified.browser.hasSession()).toBe(false);

    const verified = await passkeySignIn(authenticator);
    expect(verified.response.status).toBe(200);
    expect(verified.browser.hasSession()).toBe(true);

    // A passkey session is an admin's session, but the admin area still
    // wants its own passkey check (a sign-in is not one)...
    as(verified.browser);
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: 3 }),
    ).toMatchObject({ ok: false, status: 403, code: "verify-admin" });
    expect(await passAdminCheck(authenticator)).toEqual({
      ok: true,
      data: null,
    });
    // ...and its admin actions still want the password: a new session is
    // not a password confirmation.
    expect((await requireAdminApi()).user.id).toBe(admin.id);
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: 3 }),
    ).toMatchObject({ ok: false, status: 403, code: "reauthenticate" });
    expect(
      await db.select().from(userLimit).where(eq(userLimit.userId, target.id)),
    ).toEqual([]);
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
  });
});

describe("admin sudo", () => {
  it("asks for the password right after a fresh password and TOTP sign-in", async () => {
    const browser = await adminSignIn(admin);
    as(browser);
    await unlockAdmin(admin.id);
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: 4 }),
    ).toEqual({
      ok: false,
      status: 403,
      code: "reauthenticate",
      error: "Confirm your password to continue.",
    });
    expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: 4 }),
    ).toEqual({ ok: true, data: { capNanoUsd: 4_000_000_000 } });
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: null }),
    ).toMatchObject({ ok: true });
  });
});

describe("server actions need the app's Origin", () => {
  it("refuses admin actions without it, or with another, like a non-admin", async () => {
    const browser = await adminSignIn(admin);
    as(browser);
    await unlockAdmin(admin.id);
    expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
    const notFound = { ok: false, status: 404, error: "Not found." };
    const attempts: Record<string, string>[] = [
      { origin: "" },
      { origin: "http://evil.example" },
      { origin: "http://evil.example", "x-forwarded-host": "evil.example" },
      { origin: "null" },
      { origin: `${BASE}.evil.example` },
    ];
    for (const init of attempts) {
      const headers = browser.headers({
        "x-app-peer-ip": "203.0.113.9",
        ...init,
      });
      if (init.origin === "") {
        headers.delete("origin");
      }
      setRequestHeaders(headers);
      expect(
        await actions.setUserSpendCap({ userId: target.id, capUsd: 9 }),
        JSON.stringify(init),
      ).toEqual(notFound);
      expect(await actions.setChatEnabled({ enabled: true })).toEqual(notFound);
    }
    expect(
      await db.select().from(userLimit).where(eq(userLimit.userId, target.id)),
    ).toEqual([]);
    // The same admin, from the app's origin, goes through.
    as(browser);
    expect(
      await actions.setUserSpendCap({ userId: target.id, capUsd: 9 }),
    ).toMatchObject({ ok: true });
    await actions.setUserSpendCap({ userId: target.id, capUsd: null });
  });

  it("refuses user actions without it", async () => {
    const headers = target.browser.headers();
    headers.delete("origin");
    setRequestHeaders(headers);
    expect(await confirmPassword({ password: target.password })).toMatchObject({
      ok: false,
      status: 403,
    });
    as(target.browser, { origin: "http://evil.example" });
    expect(await confirmPassword({ password: target.password })).toMatchObject({
      ok: false,
      status: 403,
    });
    as(target.browser);
    expect(await confirmPassword({ password: target.password })).toEqual({
      ok: true,
      data: null,
    });
  });
});

describe("a banned user's session", () => {
  /** A ban row with the user's sessions left in place (a lost race). */
  async function banLeavingSessions(userId: string) {
    await db
      .insert(userBan)
      .values({ userId, reason: "itest", bannedBy: admin.id })
      .onConflictDoNothing();
  }

  /** A fresh session of `victim`, then a ban that left it in place. */
  async function bannedSession(victim: Account) {
    await db.delete(userBan).where(eq(userBan.userId, victim.id));
    await clearRateLimits();
    const signedIn = await passwordSignIn(victim.email, victim.password);
    expect(signedIn.response.status).toBe(200);
    await banLeavingSessions(victim.id);
    expect((await sessionsOf(victim.id)).length).toBeGreaterThan(0);
    return signedIn.browser;
  }

  it("is refused by every Better Auth endpoint, and deleted", async () => {
    const victim = await createVerifiedUser("sec-banned");
    await banLeavingSessions(victim.id);

    // `get-session` answers as signed out, and the session is gone.
    const read = await authFetch(victim.browser, "/get-session");
    expect(read.status).toBe(200);
    expect(await read.json()).toBeNull();
    expect(await sessionsOf(victim.id)).toEqual([]);

    // Endpoints that would work for this session if the user were not
    // banned: each is refused, and the session deleted.
    const posts: [string, Record<string, unknown>][] = [
      ["/update-user", { name: "Banned But Editing" }],
      [
        "/change-password",
        {
          currentPassword: victim.password,
          newPassword: `${victim.password} new`,
        },
      ],
      ["/two-factor/enable", { password: victim.password }],
      ["/delete-user", { password: victim.password }],
      ["/sign-out", {}],
    ];
    for (const [path, body] of posts) {
      const browser = await bannedSession(victim);
      const response = await authFetch(browser, path, { body });
      expect(response.status, path).toBe(401);
      expect(await sessionsOf(victim.id), path).toEqual([]);
    }
    for (const path of [
      "/passkey/generate-register-options",
      "/passkey/list-user-passkeys",
    ]) {
      const browser = await bannedSession(victim);
      const response = await authFetch(browser, path);
      expect(response.status, path).toBe(401);
      expect(await sessionsOf(victim.id), path).toEqual([]);
    }
    // Nothing changed: the account, its name and password are intact.
    const [row] = await db.select().from(user).where(eq(user.id, victim.id));
    expect(row?.name).toBe(victim.name);
    await db.delete(userBan).where(eq(userBan.userId, victim.id));
    await clearRateLimits();
    const back = await passwordSignIn(victim.email, victim.password);
    expect(back.response.status).toBe(200);
  });

  it("does not come back with the unban", async () => {
    const victim = await createVerifiedUser("sec-unban");
    await clearRateLimits();
    await banLeavingSessions(victim.id);
    expect(await sessionsOf(victim.id)).toHaveLength(1);
    const browser = await adminSignIn(admin);
    as(browser);
    await unlockAdmin(admin.id);
    await confirmPassword({ password: admin.password });
    expect(await actions.unbanUser({ userId: victim.id })).toEqual({
      ok: true,
      data: { wasBanned: true },
    });
    expect(await sessionsOf(victim.id)).toEqual([]);
    const read = await authFetch(victim.browser, "/get-session");
    expect(await read.json()).toBeNull();
  });

  it("never survives concurrent sign-ins around a ban", async () => {
    const victim = await createVerifiedUser("sec-race");
    const browser = await adminSignIn(admin);
    as(browser);
    await unlockAdmin(admin.id);
    await confirmPassword({ password: admin.password });
    const ROUNDS = 12;
    const SIGN_INS = 8;
    let signedInBeforeBan = 0;
    let refusedAfterBan = 0;
    for (let round = 0; round < ROUNDS; round++) {
      await db.delete(userBan).where(eq(userBan.userId, victim.id));
      await db.delete(session).where(eq(session.userId, victim.id));
      await clearRateLimits();
      const attempts = Array.from({ length: SIGN_INS }, (_, index) =>
        new Promise((resolve) => setTimeout(resolve, index * 20)).then(() =>
          passwordSignIn(victim.email, victim.password),
        ),
      );
      // The ban lands somewhere inside the burst, a little later each round.
      const ban = new Promise((resolve) =>
        setTimeout(resolve, 40 + (round % 6) * 25),
      ).then(() => actions.banUser({ userId: victim.id, reason: "race" }));
      const [results, banned] = await Promise.all([Promise.all(attempts), ban]);
      expect(banned.ok, JSON.stringify(banned)).toBe(true);
      // No session row is left, before anything reads one (a read would
      // delete it: see the test above).
      expect(await sessionsOf(victim.id), `round ${round}`).toEqual([]);
      for (const { browser: attempt, response } of results) {
        if (response.status === 200) {
          signedInBeforeBan += 1;
        } else {
          expect(response.status).toBe(403);
          refusedAfterBan += 1;
        }
        // Whatever the sign-in answered, its cookie is worth nothing now.
        if (attempt.hasSession()) {
          const read = await authFetch(attempt, "/get-session");
          expect(await read.json()).toBeNull();
        }
      }
    }
    // The burst really did straddle the ban.
    expect(signedInBeforeBan).toBeGreaterThan(0);
    expect(refusedAfterBan).toBeGreaterThan(0);
    await db.delete(userBan).where(eq(userBan.userId, victim.id));
  });
});

describe("the admin passkey check", () => {
  /** Exactly what the browser would send, for a challenge from `start`. */
  async function challenge() {
    const start = await startAdminVerification();
    if (!start.ok) {
      throw new Error(start.error);
    }
    return start.data;
  }

  async function verifiedAt(browser: Browser) {
    const token = browser.sessionToken();
    const [row] = await db
      .select({ verifiedAt: adminVerification.verifiedAt })
      .from(adminVerification)
      .innerJoin(session, eq(session.id, adminVerification.sessionId))
      .where(eq(session.token, token));
    return row?.verifiedAt ?? null;
  }

  it("is refused to anyone but an admin, and without the app's Origin", async () => {
    const notFound = { ok: false, status: 404, error: "Not found." };
    as(null);
    expect(await startAdminVerification()).toEqual(notFound);
    as(target.browser);
    expect(await startAdminVerification()).toEqual(notFound);
    expect(await finishAdminVerification({ response: {} })).toEqual(notFound);
    const browser = await adminSignIn(admin);
    as(browser, { origin: "http://evil.example" });
    expect(await startAdminVerification()).toEqual(notFound);
  });

  it("needs a passkey of the admin's own, verified, answering this session's challenge once", async () => {
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
    const browser = await adminSignIn(admin);
    as(browser);
    // No passkey: nothing to check with.
    expect(await startAdminVerification()).toMatchObject({
      ok: false,
      status: 400,
      error: "Add a passkey first.",
    });

    const own = new SoftAuthenticator(BASE, RP_ID);
    await db.insert(passkey).values(own.passkeyRow(admin.id));
    // Another account's passkey, even one stored for it, is not this admin.
    const foreign = new SoftAuthenticator(BASE, RP_ID);
    await db.insert(passkey).values(foreign.passkeyRow(target.id));
    const failed = {
      ok: false,
      status: 400,
      error: "That passkey didn't work. Try again.",
    };
    expect(await passAdminCheck(foreign)).toEqual(failed);
    // No user verification (no PIN or biometric).
    expect(await passAdminCheck(own, { userVerified: false })).toEqual(failed);
    // Another origin (a phishing page relaying the challenge).
    const phished = new SoftAuthenticator("http://evil.example", RP_ID);
    await db.insert(passkey).values(phished.passkeyRow(admin.id));
    expect(await passAdminCheck(phished)).toEqual(failed);
    expect(await verifiedAt(browser)).toBeNull();
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );

    // The real thing opens this session, once per challenge.
    const options = await challenge();
    expect(options.userVerification).toBe("required");
    expect(options.allowCredentials?.map((key) => key.id).sort()).toEqual(
      [
        own.passkeyRow(admin.id).credentialID,
        phished.passkeyRow(admin.id).credentialID,
      ].sort(),
    );
    const answer = own.authenticate(options);
    expect(await finishAdminVerification({ response: answer })).toEqual({
      ok: true,
      data: null,
    });
    expect((await requireAdminApi()).user.id).toBe(admin.id);
    expect(await finishAdminVerification({ response: answer })).toEqual(failed);

    // Another session of the same admin is not opened by it.
    const other = await adminSignIn(admin);
    as(other);
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );

    // An expired challenge is refused.
    const late = await challenge();
    await db
      .update(adminVerification)
      .set({ challengeExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(adminVerification.userId, admin.id));
    expect(
      await finishAdminVerification({ response: own.authenticate(late) }),
    ).toEqual(failed);

    // Fifteen minutes after the check, the area asks again.
    as(browser);
    await db
      .update(adminVerification)
      .set({ verifiedAt: new Date(Date.now() - 15 * 60 * 1000 - 1000) })
      .where(eq(adminVerification.userId, admin.id));
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );
    expect(await passAdminCheck(own)).toEqual({ ok: true, data: null });
    expect((await requireAdminApi()).user.id).toBe(admin.id);

    // Without a passkey left, the area is closed even inside the window.
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );
    await db.delete(passkey).where(eq(passkey.userId, target.id));
  });

  it("goes with the session", async () => {
    const browser = await adminSignIn(admin);
    as(browser);
    await unlockAdmin(admin.id);
    expect(await verifiedAt(browser)).not.toBeNull();
    const [own] = await db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.token, browser.sessionToken()));
    expect(own).toBeDefined();
    await db.delete(session).where(eq(session.id, own?.id ?? ""));
    expect(
      await db
        .select()
        .from(adminVerification)
        .where(eq(adminVerification.sessionId, own?.id ?? "")),
    ).toEqual([]);
  });
});

describe("an admin account's passkeys", () => {
  async function refusedCode(response: Response) {
    expect(response.status).toBe(403);
    return ((await response.json()) as { code: string }).code;
  }

  it("change only from a session that passed the check", async () => {
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
    const unlocked = await adminSignIn(admin);
    as(unlocked);
    await unlockAdmin(admin.id);
    const [stored] = await db
      .select({ id: passkey.id })
      .from(passkey)
      .where(eq(passkey.userId, admin.id));

    // A stolen cookie and the password: a confirmed, fresh session that
    // never passed the check adds and removes nothing.
    const thief = await adminSignIn(admin);
    as(thief);
    expect(await confirmPassword({ password: admin.password })).toMatchObject({
      ok: true,
    });
    expect(
      await refusedCode(
        await authFetch(thief, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");
    expect(
      await refusedCode(
        await authFetch(thief, "/passkey/delete-passkey", {
          body: { id: stored?.id },
        }),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");
    // The enrolment proof is for a first passkey only.
    await enrol(thief, admin);
    expect(
      await refusedCode(
        await authFetch(thief, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");

    // The session that passed the check may.
    const added = await registerPasskey(
      unlocked,
      new SoftAuthenticator(BASE, RP_ID),
    );
    expect(added.response.status).toBe(200);
    expect(
      await db.select().from(passkey).where(eq(passkey.userId, admin.id)),
    ).toHaveLength(2);

    // Not once the check ran out.
    await db
      .update(adminVerification)
      .set({ verifiedAt: new Date(Date.now() - 15 * 60 * 1000 - 1000) })
      .where(eq(adminVerification.userId, admin.id));
    expect(
      await refusedCode(
        await authFetch(unlocked, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");
  });

  it("adds the first one only after the password and the code on that session", async () => {
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
    // A brand-new session (a fresh cookie) is not enough.
    const browser = await adminSignIn(admin);
    expect(
      await refusedCode(
        await authFetch(browser, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");

    as(browser);
    expect(
      await confirmAdminEnrolment({
        password: "wrong",
        code: totp(admin.secret),
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await confirmAdminEnrolment({ password: admin.password, code: "000000" }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await confirmAdminEnrolment({ password: admin.password, code: "" }),
    ).toMatchObject({ ok: false, status: 400 });
    // Not to anyone but an admin.
    as(target.browser);
    expect(
      await confirmAdminEnrolment({ password: target.password, code: "" }),
    ).toEqual({ ok: false, status: 404, error: "Not found." });

    await enrol(browser, admin);
    // Another session of the admin is not enrolled by it.
    const other = await adminSignIn(admin);
    expect(
      await refusedCode(
        await authFetch(other, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");
    const first = await registerPasskey(
      browser,
      new SoftAuthenticator(BASE, RP_ID),
    );
    expect(first.response.status).toBe(200);
    // The first one is not a check: the area still asks.
    as(browser);
    await expect(requireAdminApi()).rejects.toBeInstanceOf(
      AdminVerificationRequiredError,
    );

    // A proof older than ten minutes no longer counts.
    await db.delete(passkey).where(eq(passkey.userId, admin.id));
    await db
      .update(adminVerification)
      .set({
        enrolmentConfirmedAt: new Date(Date.now() - 10 * 60 * 1000 - 1000),
      })
      .where(eq(adminVerification.userId, admin.id));
    expect(
      await refusedCode(
        await authFetch(browser, "/passkey/generate-register-options"),
      ),
    ).toBe("ADMIN_PASSKEY_RULE");
  });

  it("leave other accounts to the usual rule", async () => {
    const browser = await passwordSignIn(target.email, target.password);
    expect(browser.response.status).toBe(200);
    const added = await registerPasskey(
      browser.browser,
      new SoftAuthenticator(BASE, RP_ID),
    );
    expect(added.response.status).toBe(200);
    await db.delete(passkey).where(eq(passkey.userId, target.id));
  });
});

describe("admin routes", () => {
  it("tell an admin's own browser to unlock, and everyone else 404", async () => {
    const { GET } = await import("@/app/api/admin/users/route");
    const call = () => GET(new Request(`${BASE}/api/admin/users`), {});
    const browser = await adminSignIn(admin);
    as(browser);
    const locked = await call();
    expect(locked.status).toBe(403);
    expect(await locked.json()).toEqual({ error: "verify_admin" });
    as(target.browser);
    expect((await call()).status).toBe(404);
    as(null);
    expect((await call()).status).toBe(404);
    as(browser);
    await unlockAdmin(admin.id);
    expect((await call()).status).toBe(200);
  });
});

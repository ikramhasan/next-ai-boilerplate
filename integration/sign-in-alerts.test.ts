import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { passkey, session, signInDevice, user } from "@/db/schema/auth";
import { env } from "@/env";
import { revokeUserSession } from "@/lib/auth/data";
import { alertToken, DEVICE_MAX_AGE_SECONDS } from "@/lib/auth/device-token";
import {
  alertUser,
  carryDevice,
  forgetDevices,
  pruneSignInDevices,
  readSignInAlert,
  sendDueSignInAlerts,
} from "@/lib/auth/sign-in-devices";
import { mailer } from "@/lib/email/transport";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  linkFrom,
  strongPassword,
  totp,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";
import { SoftAuthenticator } from "./soft-authenticator";

// Before the app reads its environment: Google sign-in is optional.
vi.hoisted(() => {
  const { env: environment } = process;
  environment.GOOGLE_CLIENT_ID = "itest-google";
  environment.GOOGLE_CLIENT_SECRET = "itest-google-secret";
});
vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY = 24 * 60 * 60 * 1000;
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const SUBJECT = /^New sign-in to /;

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

beforeEach(clearRateLimits);

afterAll(async () => {
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

/** Not the counters: signing in many times is the point here. */
async function signIn(
  account: Pick<Account, "email" | "password">,
  browser = new Browser({ "user-agent": WINDOWS }),
) {
  await db.execute(
    sql`delete from rate_limit where key not like 'app:sign-in-alert:%'`,
  );
  const response = await authFetch(browser, "/sign-in/email", {
    body: { email: account.email, password: account.password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  expect(response.status).toBe(200);
  return browser;
}

const devicesOf = (userId: string) =>
  db
    .select()
    .from(signInDevice)
    .where(eq(signInDevice.userId, userId))
    .orderBy(signInDevice.createdAt);

async function isSignedIn(browser: Browser) {
  return (await (await authFetch(browser, "/get-session")).json()) !== null;
}

async function alertsTo(email: string): Promise<number> {
  const response = await fetch(
    `http://127.0.0.1:54333/api/v1/search?query=${encodeURIComponent(`to:"${email}" subject:"New sign-in"`)}`,
  );
  return ((await response.json()) as { messages: unknown[] }).messages.length;
}

/** Every device's email is out (or none was due). */
async function settled(userId: string) {
  await expect
    .poll(
      async () =>
        (await devicesOf(userId)).filter((device) => !device.settledAt).length,
      { timeout: 10_000 },
    )
    .toBe(0);
}

/** The hour's emails are used up. */
async function alertedThreeTimes(account: Account) {
  for (let index = 0; index < 3; index++) {
    await signIn(account);
    await settled(account.id);
  }
  expect(await alertsTo(account.email)).toBe(3);
}

async function linkOf(email: string) {
  const mail = await waitForEmail(email, SUBJECT);
  return linkFrom(mail.text, "/sign-in-alert").searchParams.get("token") ?? "";
}

async function useLink(token: unknown, headers: Record<string, string> = {}) {
  const { POST } = await import("@/app/api/sign-in-alert/route");
  const body = JSON.stringify({ token });
  return POST(
    new Request(`${BASE}/api/sign-in-alert`, {
      method: "POST",
      headers: {
        origin: BASE,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)),
        ...headers,
      },
      body,
    }),
  );
}

/** Through Google's redirect; only its token endpoint is stood in for. */
async function googleSignIn(email: string, name: string): Promise<Browser> {
  const browser = new Browser({ "user-agent": WINDOWS });
  const start = await authFetch(browser, "/sign-in/social", {
    body: { provider: "google", callbackURL: "/" },
  });
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state") ?? "";
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const idToken = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: "https://accounts.google.com",
    aud: "itest-google",
    sub: `google-${email}`,
    email,
    email_verified: true,
    name,
    iat: now,
    exp: now + 3600,
  })}.${part("signature")}`;
  const realFetch = globalThis.fetch;
  const stub = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const target = input instanceof Request ? input.url : String(input);
      return target.startsWith("https://oauth2.googleapis.com/token")
        ? Response.json({
            access_token: "itest",
            id_token: idToken,
            token_type: "Bearer",
            expires_in: 3600,
          })
        : realFetch(input, init);
    });
  try {
    const back = await authFetch(
      browser,
      `/callback/google?code=itest&state=${encodeURIComponent(state)}`,
    );
    expect(back.headers.get("location")).not.toContain("error");
  } finally {
    stub.mockRestore();
  }
  expect(browser.hasSession()).toBe(true);
  return browser;
}

describe("what counts as a new device", () => {
  it("says nothing about signing up, or about the same browser again", async () => {
    const account = await createVerifiedUser("alerts-first");
    // Updated, on another network, signed out and in: the same browser.
    await authFetch(account.browser, "/sign-out", { body: {} });
    account.browser.extraHeaders["user-agent"] = WINDOWS;
    account.browser.extraHeaders["cf-connecting-ip"] = "203.0.113.9";
    await signIn(account, account.browser);
    const devices = await devicesOf(account.id);
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      browser: null,
      os: null,
      alertId: null,
    });
    expect(devices[0]?.settledAt).not.toBeNull();
    expect(await alertsTo(account.email)).toBe(0);
  });

  it("starts quietly for an account from before this existed", async () => {
    const account = await createVerifiedUser("alerts-existing");
    await db.delete(signInDevice).where(eq(signInDevice.userId, account.id));
    await db
      .update(user)
      .set({ devicesKnownSince: null })
      .where(eq(user.id, account.id));
    await signIn(account);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(0);
    await signIn(account, new Browser({ "user-agent": IPHONE }));
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
  });

  it("emails about another browser, once, naming it in words", async () => {
    const account = await createVerifiedUser("alerts-new");
    const other = await signIn(account);
    const mail = await waitForEmail(account.email, SUBJECT);
    expect(mail.text).toContain("Chrome on Windows");
    expect(mail.html).toContain("Chrome on Windows");
    expect(mail.text).not.toContain(account.name);
    await settled(account.id);
    await signIn(account, other);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
  });

  it("does not take a made-up or someone else's device cookie", async () => {
    const account = await createVerifiedUser("alerts-forged");
    const stranger = await createVerifiedUser("alerts-stranger");
    const cookie = stranger.browser.cookies.get("app.device") ?? "";
    expect(cookie).toHaveLength(43);
    const browser = new Browser({ "user-agent": WINDOWS });
    browser.cookies.set("app.device", cookie);
    await signIn(account, browser);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
    // Kept, so the other account stays recognized in this browser.
    expect(browser.cookies.get("app.device")).toBe(cookie);
  });

  it("waits for the second factor, and ignores replaced sessions", async () => {
    const account = await createVerifiedUser("alerts-2fa");
    const enabled = await authFetch(account.browser, "/two-factor/enable", {
      body: { password: account.password },
    });
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    // Even with the device cookie gone, turning it on is not a sign-in.
    account.browser.cookies.delete("app.device");
    const verified = await authFetch(
      account.browser,
      "/two-factor/verify-totp",
      { body: { code: totp(secret) } },
    );
    expect(verified.status).toBe(200);
    expect(await devicesOf(account.id)).toHaveLength(1);

    const other = await signIn(account);
    expect(other.hasSession()).toBe(false);
    expect(await devicesOf(account.id)).toHaveLength(1);
    const second = await authFetch(other, "/two-factor/verify-totp", {
      body: { code: totp(secret, Date.now() + 30_000) },
    });
    expect(second.status).toBe(200);
    expect(await devicesOf(account.id)).toHaveLength(2);
    await waitForEmail(account.email, SUBJECT);
  });
});

describe("the other ways in", () => {
  it("covers a passkey", async () => {
    const account = await createVerifiedUser("alerts-way-passkey");
    const key = new SoftAuthenticator(BASE, new URL(BASE).hostname);
    await db.insert(passkey).values(key.passkeyRow(account.id));
    const other = new Browser({ "user-agent": IPHONE });
    const options = await authFetch(
      other,
      "/passkey/generate-authenticate-options",
    );
    const response = key.authenticate(await options.json(), {
      userVerified: true,
    });
    const done = await authFetch(other, "/passkey/verify-authentication", {
      body: { response },
    });
    expect(done.status).toBe(200);
    const mail = await waitForEmail(account.email, SUBJECT);
    expect(mail.text).toContain("Safari on iPhone");
  });

  it("covers Google, and says nothing when it creates the account", async () => {
    const account = await createVerifiedUser("alerts-way-google");
    await googleSignIn(account.email, account.name);
    await waitForEmail(account.email, SUBJECT);

    const email = uniqueEmail("alerts-google-new");
    const browser = await googleSignIn(email, "Google Person");
    expect(browser.cookies.get("app.device")).toHaveLength(43);
    const [created] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email));
    await settled(created?.id ?? "");
    expect(await alertsTo(email)).toBe(0);
  });
});

describe("the email cannot be stopped", () => {
  it("batches a burst, and leaves no device out", async () => {
    const account = await createVerifiedUser("alerts-burst");
    await alertedThreeTimes(account);
    await Promise.all([signIn(account), signIn(account), signIn(account)]);
    await sendDueSignInAlerts();
    expect(await alertsTo(account.email)).toBe(3);
    const waiting = (await devicesOf(account.id)).filter(
      (device) => !(device.settledAt || device.alertId),
    );
    expect(waiting).toHaveLength(3);
    // The hour is over: one email about all of them.
    await clearRateLimits();
    await sendDueSignInAlerts();
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(4);
  });

  it("recognizes a device only once its email was accepted, and tries again", async () => {
    const account = await createVerifiedUser("alerts-smtp");
    const send = vi
      .spyOn(mailer, "sendMail")
      .mockRejectedValue(new Error("451 try later"));
    try {
      const other = await signIn(account);
      // The sign-in itself is fine.
      expect(await isSignedIn(other)).toBe(true);
      await expect.poll(() => send.mock.calls.length).toBe(1);
      await signIn(account, other);
    } finally {
      send.mockRestore();
    }
    const [, device] = await devicesOf(account.id);
    expect(device?.settledAt).toBeNull();
    await sendDueSignInAlerts();
    expect(await alertsTo(account.email)).toBe(0);
    await sendDueSignInAlerts(new Date(Date.now() + 16 * 60_000));
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
  });

  it("sends one email when mail is back, then one for the rest", async () => {
    const account = await createVerifiedUser("alerts-outage");
    const send = vi
      .spyOn(mailer, "sendMail")
      .mockRejectedValue(new Error("451 try later"));
    // The scheduler's pass covers every account: count this one's only.
    const tries = () =>
      send.mock.calls.filter(([mail]) => mail.to === account.email).length;
    try {
      await signIn(account);
      await expect.poll(tries).toBe(1);
      // Two more, as rows: a sign-in's own try runs in the background, and
      // one still under way below would find the mail server back.
      await db.insert(signInDevice).values([
        { userId: account.id, browser: "Firefox", os: "Linux" },
        { userId: account.id, browser: "Edge", os: "Windows" },
      ]);
      await alertUser(account.id);
      expect(tries()).toBe(1);
    } finally {
      send.mockRestore();
    }
    // Days of failures: the scheduler's next try is hours away.
    await db
      .update(signInDevice)
      .set({
        createdAt: new Date(Date.now() - 5 * DAY),
        alertTriedAt: sql`case when alert_id is null then null else now() - interval '20 minutes' end`,
      })
      .where(
        and(
          eq(signInDevice.userId, account.id),
          isNull(signInDevice.settledAt),
        ),
      );
    await sendDueSignInAlerts();
    expect(await alertsTo(account.email)).toBe(0);
    // A device noted now is not kept waiting for that, even when the last
    // try was too recent for its own sign-in to try again.
    await db
      .update(signInDevice)
      .set({ alertTriedAt: new Date() })
      .where(
        and(
          eq(signInDevice.userId, account.id),
          isNotNull(signInDevice.alertId),
          isNull(signInDevice.settledAt),
        ),
      );
    await signIn(account);
    expect(await alertsTo(account.email)).toBe(0);
    await sendDueSignInAlerts(new Date(Date.now() + 16 * 60_000));
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(2);
  });

  it("retries an unsent email at the next sign-in", async () => {
    const account = await createVerifiedUser("alerts-recovered");
    const send = vi
      .spyOn(mailer, "sendMail")
      .mockRejectedValue(new Error("451 try later"));
    try {
      await signIn(account);
      await expect.poll(() => send.mock.calls.length).toBeGreaterThan(0);
    } finally {
      send.mockRestore();
    }
    await db
      .update(signInDevice)
      .set({ alertTriedAt: new Date(Date.now() - 20 * 60_000) })
      .where(
        and(
          eq(signInDevice.userId, account.id),
          isNull(signInDevice.settledAt),
        ),
      );
    await signIn(account);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(2);
  });

  it("claims one email at a time when sign-ins arrive together", async () => {
    const account = await createVerifiedUser("alerts-together");
    const alerts = async () =>
      new Set(
        (await devicesOf(account.id)).flatMap((row) => row.alertId ?? []),
      );
    const send = vi
      .spyOn(mailer, "sendMail")
      .mockRejectedValue(new Error("451 try later"));
    try {
      await Promise.all([signIn(account), signIn(account), signIn(account)]);
      // Whichever of them claims it meets the refusing mail server.
      await Promise.allSettled([1, 2, 3].map(() => alertUser(account.id)));
      expect((await alerts()).size).toBe(1);
    } finally {
      send.mockRestore();
    }
    await alertUser(account.id, new Date(Date.now() + 16 * 60_000));
    await settled(account.id);
    expect(await alertsTo(account.email)).toBeLessThanOrEqual(2);
  });

  it("is written in the language the account had before the sign-in", async () => {
    const account = await createVerifiedUser("alerts-language");
    const browser = new Browser({ "user-agent": WINDOWS });
    browser.cookies.set("app_locale", "bn");
    await signIn(account, browser);
    const mail = await waitForEmail(account.email, SUBJECT);
    expect(mail.html).toContain('<html lang="en">');
  });

  it("still goes out after the session was revoked", async () => {
    const account = await createVerifiedUser("alerts-cover");
    await alertedThreeTimes(account);
    const held = await signIn(account);
    const row = await db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.token, held.sessionToken()));
    expect(await revokeUserSession(account.id, row[0]?.id ?? "")).toBe(true);
    await clearRateLimits();
    await sendDueSignInAlerts();
    await expect.poll(() => alertsTo(account.email)).toBe(4);
  });
});

describe("the link", () => {
  it("changes nothing when opened, and signs out only that device", async () => {
    const account = await createVerifiedUser("alerts-link");
    const other = await signIn(account);
    // A second session of the same browser, its cookie kept elsewhere.
    const copy = new Browser();
    for (const [name, value] of other.cookies) {
      copy.cookies.set(name, value);
    }
    await signIn(account, other);
    const token = await linkOf(account.email);

    const opened = await readSignInAlert(token, null);
    expect(opened).toMatchObject({
      status: "open",
      devices: [{ browser: "Chrome", os: "Windows", current: false }],
    });
    expect(await isSignedIn(other)).toBe(true);

    expect((await useLink(token)).status).toBe(200);
    expect(await isSignedIn(other)).toBe(false);
    expect(await isSignedIn(copy)).toBe(false);
    expect(await isSignedIn(account.browser)).toBe(true);
    expect(await readSignInAlert(token, null)).toEqual({
      status: "ended",
      hasPassword: true,
      hasPasskeys: false,
    });
    // Used again: still fine, and nothing more happens.
    expect((await useLink(token)).status).toBe(200);
    expect(await isSignedIn(account.browser)).toBe(true);

    // The browser is new again.
    await settled(account.id);
    await signIn(account, other);
    await expect.poll(() => alertsTo(account.email)).toBe(2);
  });

  it("follows a session through a password change", async () => {
    const account = await createVerifiedUser("alerts-password");
    const intruder = await signIn(account);
    const token = await linkOf(account.email);
    const before = intruder.sessionToken();
    // Without the device cookie, to slip away from the link.
    intruder.cookies.delete("app.device");
    const changed = await authFetch(intruder, "/change-password", {
      body: {
        currentPassword: account.password,
        newPassword: strongPassword(),
        revokeOtherSessions: true,
      },
    });
    expect(changed.status).toBe(200);
    expect(intruder.sessionToken()).not.toBe(before);
    expect(await isSignedIn(intruder)).toBe(true);
    await useLink(token);
    expect(await isSignedIn(intruder)).toBe(false);
  });

  it("ends a session tied to a device the link has signed out", async () => {
    const account = await createVerifiedUser("alerts-race");
    const intruder = await signIn(account);
    const token = await linkOf(account.email);
    await useLink(token);
    const [, device] = await devicesOf(account.id);
    const late = await signIn(account, intruder);
    const [row] = await db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.token, late.sessionToken()));
    await carryDevice(device?.id ?? "", row?.id ?? "");
    expect(await isSignedIn(late)).toBe(false);
  });

  it("is signed, same-origin only, and runs out", async () => {
    const account = await createVerifiedUser("alerts-invalid");
    const other = await signIn(account);
    const token = await linkOf(account.email);
    const refused = [
      [await useLink(token, { origin: "https://evil.example" }), 403],
      [await useLink(`${token.slice(0, -1)}!`), 404],
      [
        await useLink(alertToken("wrong secret", token.split(".")[0] ?? "")),
        404,
      ],
      [
        await useLink(alertToken(env.BETTER_AUTH_SECRET, crypto.randomUUID())),
        404,
      ],
      [await useLink(42), 400],
    ] as const;
    for (const [response, status] of refused) {
      expect(response.status).toBe(status);
    }
    await db
      .update(signInDevice)
      .set({ alertTriedAt: new Date(Date.now() - 31 * DAY) })
      .where(eq(signInDevice.userId, account.id));
    expect((await useLink(token)).status).toBe(404);
    expect(await readSignInAlert(token, null)).toEqual({ status: "invalid" });
    expect(await isSignedIn(other)).toBe(true);
  });

  it("says when there are passkeys, which outlive a reset", async () => {
    const account = await createVerifiedUser("alerts-passkey");
    await signIn(account);
    const token = await linkOf(account.email);
    await db.insert(passkey).values({
      userId: account.id,
      publicKey: "x",
      credentialID: crypto.randomUUID(),
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
    });
    await useLink(token);
    expect(await readSignInAlert(token, null)).toMatchObject({
      hasPasskeys: true,
    });
  });
});

describe("how long devices are kept", () => {
  it("forgets a device signed out in Settings, but not its other sessions' link", async () => {
    const account = await createVerifiedUser("alerts-settings");
    const other = await signIn(account);
    const first = other.sessionToken();
    const kept = new Browser();
    for (const [name, value] of other.cookies) {
      kept.cookies.set(name, value);
    }
    await signIn(account, other);
    const token = await linkOf(account.email);
    await settled(account.id);
    // The intruder revokes one of two sessions to make the link useless.
    const [second] = await db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.token, other.sessionToken()));
    expect(first).not.toBe(other.sessionToken());
    await revokeUserSession(account.id, second?.id ?? "");
    expect(await isSignedIn(kept)).toBe(true);
    await useLink(token);
    expect(await isSignedIn(kept)).toBe(false);
    await signIn(account, other);
    await expect.poll(() => alertsTo(account.email)).toBe(2);
  });

  it("forgets alerted devices after a password reset, except the browser used", async () => {
    const account = await createVerifiedUser("alerts-reset");
    const intruder = await signIn(account);
    await waitForEmail(account.email, SUBJECT);
    await settled(account.id);
    await authFetch(account.browser, "/request-password-reset", {
      body: { email: account.email, redirectTo: "/reset-password" },
      headers: { "x-captcha-response": CAPTCHA },
    });
    const mail = await waitForEmail(account.email, /reset/i);
    const link = linkFrom(mail.text, "/reset-password");
    const password = strongPassword();
    const reset = await authFetch(account.browser, "/reset-password", {
      body: { newPassword: password, token: link.searchParams.get("token") },
    });
    expect(reset.status).toBe(200);
    await signIn({ email: account.email, password }, account.browser);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
    await signIn({ email: account.email, password }, intruder);
    await expect.poll(() => alertsTo(account.email)).toBe(2);
  });

  it("forgets every other device when they are signed out, the quiet first too", async () => {
    const account = await createVerifiedUser("alerts-others");
    const owner = await signIn(account);
    await settled(account.id);
    await db
      .update(signInDevice)
      .set({ createdAt: new Date(Date.now() - 90 * DAY) })
      .where(eq(signInDevice.userId, account.id));
    // A password reset leaves devices from long ago alone.
    await forgetDevices(account.id, "recent", owner.headers());
    await signIn(account, account.browser);
    expect(await alertsTo(account.email)).toBe(1);
    await forgetDevices(account.id, "all", owner.headers());
    await signIn(account, owner);
    await settled(account.id);
    expect(await alertsTo(account.email)).toBe(1);
    await signIn(account, account.browser);
    await expect.poll(() => alertsTo(account.email)).toBe(2);
  });

  it("removes rows once their cookie has run out, not before", async () => {
    const account = await createVerifiedUser("alerts-prune");
    const aged = (days: number) =>
      db
        .update(signInDevice)
        .set({ lastSignInAt: new Date(Date.now() - days * DAY) })
        .where(and(eq(signInDevice.userId, account.id)));
    const limit = DEVICE_MAX_AGE_SECONDS / 86_400;
    await aged(limit - 1);
    await pruneSignInDevices();
    expect(await devicesOf(account.id)).toHaveLength(1);
    await aged(limit + 1);
    await pruneSignInDevices();
    expect(await devicesOf(account.id)).toHaveLength(0);
    // The account is not new again: its next sign-in is a new device.
    await signIn(account, account.browser);
    await expect.poll(() => alertsTo(account.email)).toBe(1);
  });
});

import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { authEvent, passkey, session, user } from "@/db/schema/auth";
import { deleteAllUserAvatars, getUserAvatar } from "@/lib/auth/avatar";
import {
  listUserPasskeys,
  listUserSessions,
  revokeUserSession,
} from "@/lib/auth/data";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  countEmails,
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

// Every request may wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const avatarIds: string[] = [];

beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  for (const id of avatarIds) {
    await deleteAllUserAvatars(id).catch(() => undefined);
  }
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

type Answer = { value: { status: number; body: string }; ms: number };

/**
 * The answer and how long it takes: the fastest of three. A busy machine or
 * a slow outside service (the captcha, the breached-password check) only
 * ever adds time to one of them; a step only some accounts take adds it to
 * all three.
 */
async function timed<T>(run: () => Promise<T>) {
  const values: T[] = [];
  let ms = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 3; round++) {
    await clearRateLimits();
    const started = performance.now();
    values.push(await run());
    ms = Math.min(ms, performance.now() - started);
  }
  const [value] = values as [T];
  expect(values).toEqual([value, value, value]);
  return { value, ms };
}

async function photoWithExif(): Promise<Blob> {
  const png = await sharp({
    create: { width: 900, height: 600, channels: 3, background: "#3366ff" },
  })
    .jpeg()
    .withExif({ IFD0: { Copyright: "secret-gps-and-camera-data" } })
    .toBuffer();
  return new Blob([new Uint8Array(png)], { type: "image/jpeg" });
}

describe("sign-up, verification and sign-in", () => {
  it("creates a UUID user, stores a clean 512px avatar, verifies and signs in", async () => {
    const browser = new Browser();
    const email = uniqueEmail("journey");
    const password = strongPassword();

    const response = await signUp(browser, {
      name: "Journey User",
      email,
      password,
      photo: await photoWithExif(),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(browser.hasSession()).toBe(false);

    // Not verified yet: a correct password is refused and re-sends the link.
    const early = await authFetch(browser, "/sign-in/email", {
      body: { email, password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(early.status).toBe(403);
    expect(browser.hasSession()).toBe(false);

    const [row] = await db.select().from(user).where(eq(user.email, email));
    expect(row?.id).toMatch(UUID);
    expect(row?.emailVerified).toBe(false);
    avatarIds.push(row?.id ?? "");
    expect(row?.image).toMatch(/^\/api\/avatar\?v=[0-9a-f-]{36}$/);
    expect(row?.avatarKey).toMatch(new RegExp(`^avatars/${row?.id}/`));

    const stored = await getUserAvatar(row?.id ?? "");
    const bytes = Buffer.from(await new Response(stored?.body).arrayBuffer());
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([512, 512]);
    expect(meta.exif).toBeUndefined();
    expect(bytes.includes(Buffer.from("secret-gps"))).toBe(false);

    const mail = await waitForEmail(email, /Confirm your email/);
    // A first name only: a name can carry someone else's message.
    expect(mail.html).toContain("Hi Journey,");
    expect(mail.html).not.toContain("Journey User");
    const link = linkFrom(mail.text, "/api/auth/verify-email");
    // Built from BETTER_AUTH_URL, not from any request header.
    expect(link.origin).toBe(BASE);
    const verify = await authFetch(browser, `/verify-email${link.search}`);
    expect(verify.status).toBe(302);
    expect(verify.headers.get("location")).toBe("/verify-email?status=ok");
    // Verification never signs anyone in.
    expect(browser.hasSession()).toBe(false);

    const signIn = await authFetch(browser, "/sign-in/email", {
      body: { email, password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(signIn.status).toBe(200);
    expect(browser.hasSession()).toBe(true);
    const current = await (await authFetch(browser, "/get-session")).json();
    expect(current.user.id).toBe(row?.id);
    expect(current.user.emailVerified).toBe(true);
    expect(current.user).not.toHaveProperty("avatarKey");

    const events = await db
      .select({ type: authEvent.type })
      .from(authEvent)
      .where(eq(authEvent.userId, row?.id ?? ""));
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining(["sign_up", "email_verified", "sign_in"]),
    );
  });

  it("rejects a breached password, an SVG photo and a client-chosen image URL", async () => {
    const browser = new Browser();
    const breached = await signUp(browser, {
      name: "Pwned",
      email: uniqueEmail("pwned"),
      password: "password1234",
    });
    expect(breached.status).toBe(400);
    expect((await breached.json()).error).toBe("password_compromised");

    const svg = new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ],
      { type: "image/png" },
    );
    const svgResponse = await signUp(browser, {
      name: "Svg",
      email: uniqueEmail("svg"),
      password: strongPassword(),
      photo: svg,
    });
    expect(svgResponse.status).toBe(400);
    expect((await svgResponse.json()).field).toBe("photo");

    const { browser: signedIn } = await createVerifiedUser("image-url");
    const update = await authFetch(signedIn, "/update-user", {
      body: { image: "https://evil.example/pixel.gif" },
    });
    expect(update.status).toBe(400);
    expect((await update.json()).code).toBe("IMAGE_NOT_ALLOWED");
  });
});

describe("no account enumeration", () => {
  it("answers sign-up, sign-in, reset and resend identically", async () => {
    const existing = await createVerifiedUser("enum");
    const unverifiedEmail = uniqueEmail("enum-unverified");
    await signUp(new Browser(), {
      name: "Unverified",
      email: unverifiedEmail,
      password: strongPassword(),
    });
    await clearRateLimits();
    const unknown = uniqueEmail("enum-unknown");

    // Sign-up: same status and body for a taken and a fresh address.
    const signUps: Answer[] = [];
    for (const emailOf of [
      () => existing.email,
      () => uniqueEmail("enum-fresh"),
    ]) {
      signUps.push(
        await timed(async () => {
          const response = await signUp(new Browser(), {
            name: "Enum",
            email: emailOf(),
            password: strongPassword(),
          });
          return { status: response.status, body: await response.text() };
        }),
      );
    }
    expect(signUps[0]?.value).toEqual(signUps[1]?.value);
    expect(
      Math.abs((signUps[0]?.ms ?? 0) - (signUps[1]?.ms ?? 0)),
    ).toBeLessThan(400);

    // Sign-in with a wrong password: verified, unverified and unknown look
    // the same.
    await clearRateLimits();
    const signIns: Answer[] = [];
    for (const email of [existing.email, unverifiedEmail, unknown]) {
      signIns.push(
        await timed(async () => {
          const response = await authFetch(new Browser(), "/sign-in/email", {
            body: { email, password: "wrong password 123" },
            headers: { "x-captcha-response": CAPTCHA },
          });
          return { status: response.status, body: await response.text() };
        }),
      );
      await clearRateLimits();
    }
    expect(signIns[0]?.value.status).toBe(401);
    expect(signIns[1]?.value).toEqual(signIns[0]?.value);
    expect(signIns[2]?.value).toEqual(signIns[0]?.value);
    const signInTimes = signIns.map((entry) => entry.ms);
    expect(Math.max(...signInTimes) - Math.min(...signInTimes)).toBeLessThan(
      300,
    );

    // Forgot password and resend verification.
    for (const path of [
      "/request-password-reset",
      "/send-verification-email",
    ]) {
      const answers: Answer[] = [];
      for (const email of [existing.email, unverifiedEmail, unknown]) {
        await clearRateLimits();
        answers.push(
          await timed(async () => {
            const response = await authFetch(new Browser(), path, {
              body: { email, callbackURL: "/verify-email" },
              headers: { "x-captcha-response": CAPTCHA },
            });
            return { status: response.status, body: await response.text() };
          }),
        );
      }
      expect(answers[0]?.value.status).toBe(200);
      expect(answers[1]?.value).toEqual(answers[0]?.value);
      expect(answers[2]?.value).toEqual(answers[0]?.value);
      const times = answers.map((entry) => entry.ms);
      expect(Math.max(...times) - Math.min(...times)).toBeLessThan(300);
    }
  }, 60_000);
});

describe("rate limits", () => {
  it("limits sign-in attempts and ignores spoofed forwarding headers", async () => {
    const email = uniqueEmail("ratelimit");
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await authFetch(
        new Browser({
          // The TCP peer, as the request guard records it (it replaces any
          // client-sent copy before the app sees the request).
          "x-app-peer-ip": "198.51.100.200",
          // A different spoofed client IP on every request.
          "x-forwarded-for": `203.0.113.${attempt + 1}`,
          "x-real-ip": `198.51.100.${attempt + 1}`,
          "cf-connecting-ip": `192.0.2.${attempt + 1}`,
          "x-app-client-ip": `192.0.2.${attempt + 100}`,
        }),
        "/sign-in/email",
        {
          body: { email, password: "wrong password 123" },
          headers: { "x-captcha-response": CAPTCHA },
        },
      );
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429, 429]);
  });

  it("never puts clients without a per-client address in one bucket", async () => {
    // Behind a proxy, a tunnel or Docker's port forwarding every request
    // comes from the same private peer. Many failed sign-ins for one
    // account must not lock anyone else out; the per-email limit still
    // holds for that account.
    const shared = { "x-app-peer-ip": "172.18.0.5" };
    const attacked = uniqueEmail("shared-attacked");
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      const response = await authFetch(new Browser(shared), "/sign-in/email", {
        body: { email: attacked, password: "wrong password 123" },
        headers: { "x-captcha-response": CAPTCHA },
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);
    const bystander = await authFetch(new Browser(shared), "/sign-in/email", {
      body: { email: uniqueEmail("shared-bystander"), password: "whatever 1" },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(bystander.status).toBe(401);
    const { rows } = await db.execute<{ key: string }>(
      sql`select key from rate_limit where key like '%sign-in%' and key not like 'app:%'`,
    );
    expect(rows).toEqual([]);
  });

  it("limits a single address across IPs (per-account limit)", async () => {
    const email = uniqueEmail("account-limit");
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      // Clearing only the per-IP counters simulates many attacker IPs.
      await db.execute(sql`delete from rate_limit where key not like 'app:%'`);
      const response = await authFetch(
        new Browser(),
        "/request-password-reset",
        {
          body: { email },
          headers: { "x-captcha-response": CAPTCHA },
        },
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
  });

  it("requires the captcha", async () => {
    const response = await authFetch(new Browser(), "/sign-in/email", {
      body: { email: uniqueEmail("captcha"), password: "whatever 12345" },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("MISSING_RESPONSE");
  });
});

describe("tokens", () => {
  it("reset links are single-use, and a reset spends the other links", async () => {
    const account = await createVerifiedUser("reset");
    const requestReset = async () => {
      const after = Date.now();
      await authFetch(new Browser(), "/request-password-reset", {
        body: { email: account.email },
        headers: { "x-captcha-response": CAPTCHA },
      });
      const mail = await waitForEmail(account.email, /Reset your/, { after });
      return linkFrom(mail.text, "/reset-password").searchParams.get("token");
    };
    const first = await requestReset();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const second = await requestReset();
    expect(first).toBeTruthy();
    expect(second).not.toBe(first);

    // A second device stays signed in until the reset.
    const otherDevice = new Browser();
    await clearRateLimits();
    await authFetch(otherDevice, "/sign-in/email", {
      body: { email: account.email, password: account.password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(otherDevice.hasSession()).toBe(true);

    const newPassword = strongPassword();
    const reset = await authFetch(new Browser(), "/reset-password", {
      body: { token: second, newPassword },
    });
    expect(reset.status).toBe(200);

    const reuse = await authFetch(new Browser(), "/reset-password", {
      body: { token: second, newPassword: strongPassword() },
    });
    expect(reuse.status).toBe(400);
    const older = await authFetch(new Browser(), "/reset-password", {
      body: { token: first, newPassword: strongPassword() },
    });
    expect(older.status).toBe(400);

    // Every session, on every device, is gone.
    const sessions = await db
      .select()
      .from(session)
      .where(eq(session.userId, account.id));
    expect(sessions).toHaveLength(0);
    for (const device of [account.browser, otherDevice]) {
      const current = await (await authFetch(device, "/get-session")).json();
      expect(current).toBeNull();
    }

    // The new password works, the old one does not; a notice was sent.
    await clearRateLimits();
    const old = await authFetch(new Browser(), "/sign-in/email", {
      body: { email: account.email, password: account.password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(old.status).toBe(401);
    const fresh = await authFetch(new Browser(), "/sign-in/email", {
      body: { email: account.email, password: newPassword },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(fresh.status).toBe(200);
    await waitForEmail(account.email, /password was reset/);
  });

  it("a verification link does nothing the second time", async () => {
    const browser = new Browser();
    const email = uniqueEmail("verify-twice");
    await signUp(browser, { name: "Twice", email, password: strongPassword() });
    const mail = await waitForEmail(email, /Confirm your email/);
    const link = linkFrom(mail.text, "/api/auth/verify-email");
    await authFetch(browser, `/verify-email${link.search}`);
    const again = await authFetch(browser, `/verify-email${link.search}`);
    expect(again.status).toBe(302);
    expect(browser.hasSession()).toBe(false);
    const tampered = await authFetch(
      browser,
      `/verify-email?token=${link.searchParams.get("token")}x&callbackURL=%2Fverify-email%3Fstatus%3Dok`,
    );
    expect(tampered.headers.get("location")).toContain("error=INVALID_TOKEN");
  });
});

describe("sessions and two-factor", () => {
  it("changing the password signs out other devices and sends a notice", async () => {
    const account = await createVerifiedUser("change");
    const other = new Browser();
    await clearRateLimits();
    await authFetch(other, "/sign-in/email", {
      body: { email: account.email, password: account.password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    const newPassword = strongPassword();
    const change = await authFetch(account.browser, "/change-password", {
      body: {
        currentPassword: account.password,
        newPassword,
        revokeOtherSessions: true,
      },
    });
    expect(change.status).toBe(200);
    expect(await (await authFetch(other, "/get-session")).json()).toBeNull();
    const mine = await (
      await authFetch(account.browser, "/get-session")
    ).json();
    expect(mine?.user.id).toBe(account.id);
    await waitForEmail(account.email, /password was changed/);
  });

  it("two-factor cannot be skipped after the password step", async () => {
    const account = await createVerifiedUser("totp");
    const enable = await authFetch(account.browser, "/two-factor/enable", {
      body: { password: account.password },
    });
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = await enable.json();
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    const enrolled = await authFetch(
      account.browser,
      "/two-factor/verify-totp",
      {
        body: { code: totp(secret) },
      },
    );
    expect(enrolled.status).toBe(200);

    await clearRateLimits();
    const browser = new Browser();
    const step1 = await authFetch(browser, "/sign-in/email", {
      body: { email: account.email, password: account.password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(step1.status).toBe(200);
    expect((await step1.json()).twoFactorRedirect).toBe(true);
    // Only the pending-challenge cookie, no session.
    expect(browser.hasSession()).toBe(false);
    expect(await (await authFetch(browser, "/get-session")).json()).toBeNull();

    // Remembering the device is refused.
    const trust = await authFetch(browser, "/two-factor/verify-totp", {
      body: { code: totp(secret), trustDevice: true },
    });
    expect(trust.status).toBe(400);

    const wrong = await authFetch(browser, "/two-factor/verify-totp", {
      body: { code: "000000" },
    });
    expect(wrong.status).toBe(401);
    expect(browser.hasSession()).toBe(false);

    const backup = await authFetch(browser, "/two-factor/verify-backup-code", {
      body: { code: backupCodes[0] },
    });
    expect(backup.status).toBe(200);
    expect(browser.hasSession()).toBe(true);

    // The same backup code cannot be used twice.
    await clearRateLimits();
    const again = new Browser();
    await authFetch(again, "/sign-in/email", {
      body: { email: account.email, password: account.password },
      headers: { "x-captcha-response": CAPTCHA },
    });
    const reused = await authFetch(again, "/two-factor/verify-backup-code", {
      body: { code: backupCodes[0] },
    });
    expect(reused.status).toBe(401);
    expect(again.hasSession()).toBe(false);
  });
});

describe("authorization", () => {
  it("user A cannot read or change user B's avatar, sessions or passkeys", async () => {
    const a = await createVerifiedUser("owner-a");
    const b = await createVerifiedUser("owner-b");
    avatarIds.push(a.id, b.id);
    const avatarRoute = await import("@/app/api/avatar/route");

    // B uploads a photo through the route, as B.
    const photo = await photoWithExif();
    const form = new FormData();
    form.set("photo", photo, "me.jpg");
    const encoded = new Response(form);
    const body = new Uint8Array(await encoded.arrayBuffer());
    setRequestHeaders(
      b.browser.headers({
        "content-type": encoded.headers.get("content-type") ?? "",
        "content-length": String(body.byteLength),
      }),
    );
    const upload = await avatarRoute.POST(
      new Request(`${BASE}/api/avatar`, {
        method: "POST",
        headers: b.browser.headers({
          "content-type": encoded.headers.get("content-type") ?? "",
          "content-length": String(body.byteLength),
        }),
        body,
      }),
      {},
    );
    expect(upload.status).toBe(200);

    // A asks for "the avatar" (there is no way to name B's) and gets none.
    setRequestHeaders(a.browser.headers());
    const asA = await avatarRoute.GET(
      new Request(`${BASE}/api/avatar?userId=${b.id}`, {
        headers: a.browser.headers(),
      }),
      {},
    );
    expect(asA.status).toBe(404);
    setRequestHeaders(b.browser.headers());
    const asB = await avatarRoute.GET(
      new Request(`${BASE}/api/avatar`, { headers: b.browser.headers() }),
      {},
    );
    expect(asB.status).toBe(200);
    expect(asB.headers.get("content-type")).toBe("image/webp");

    // Anonymous and cross-site requests are refused.
    setRequestHeaders(new Headers());
    const anonymous = await avatarRoute.GET(
      new Request(`${BASE}/api/avatar`),
      {},
    );
    expect(anonymous.status).toBe(401);
    const crossSite = await avatarRoute.POST(
      new Request(`${BASE}/api/avatar`, {
        method: "POST",
        headers: b.browser.headers({ origin: "https://evil.example" }),
        body,
      }),
      {},
    );
    expect(crossSite.status).toBe(403);

    // Sessions: A's revoke cannot touch B's session.
    const [bSession] = await listUserSessions(b.id, b.session.session.id);
    expect(bSession).toBeDefined();
    expect(await revokeUserSession(a.id, bSession?.id ?? "")).toBe(false);
    expect(
      (await listUserSessions(a.id, "")).map((row) => row.id),
    ).not.toContain(bSession?.id);
    expect(
      await (await authFetch(b.browser, "/get-session")).json(),
    ).not.toBeNull();

    // Passkeys: B has one; A can neither list, rename nor delete it.
    const [bPasskey] = await db
      .insert(passkey)
      .values({
        userId: b.id,
        name: "B's key",
        publicKey: "test",
        credentialID: `cred-${crypto.randomUUID()}`,
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
      })
      .returning();
    expect(await listUserPasskeys(a.id)).toEqual([]);
    const listed = await (
      await authFetch(a.browser, "/passkey/list-user-passkeys")
    ).json();
    expect(listed).toEqual([]);
    const rename = await authFetch(a.browser, "/passkey/update-passkey", {
      body: { id: bPasskey?.id, name: "owned" },
    });
    expect(rename.ok).toBe(false);
    const remove = await authFetch(a.browser, "/passkey/delete-passkey", {
      body: { id: bPasskey?.id },
    });
    expect(remove.ok).toBe(false);
    const [still] = await db
      .select()
      .from(passkey)
      .where(and(eq(passkey.id, bPasskey?.id ?? ""), eq(passkey.userId, b.id)));
    expect(still?.name).toBe("B's key");
  });
});

describe("account deletion", () => {
  it("needs the password and removes the user's stored avatars", async () => {
    const browser = new Browser();
    const email = uniqueEmail("delete");
    const password = strongPassword();
    await signUp(browser, {
      name: "Delete Me",
      email,
      password,
      photo: await photoWithExif(),
    });
    const [row] = await db.select().from(user).where(eq(user.email, email));
    const id = row?.id ?? "";
    expect(await getUserAvatar(id)).not.toBeNull();
    const mail = await waitForEmail(email, /Confirm your email/);
    const link = linkFrom(mail.text, "/api/auth/verify-email");
    await authFetch(browser, `/verify-email${link.search}`);
    await authFetch(browser, "/sign-in/email", {
      body: { email, password },
      headers: { "x-captcha-response": CAPTCHA },
    });

    const noPassword = await authFetch(browser, "/delete-user", { body: {} });
    expect(noPassword.status).toBe(400);
    const wrong = await authFetch(browser, "/delete-user", {
      body: { password: "not the password 1" },
    });
    expect(wrong.ok).toBe(false);
    const ok = await authFetch(browser, "/delete-user", { body: { password } });
    expect(ok.status).toBe(200);

    expect(await db.select().from(user).where(eq(user.id, id))).toHaveLength(0);
    const objects = await import("@/lib/storage/s3");
    const { avatarsPrefix } = await import("@/lib/storage/keys");
    expect(await objects.deletePrefix(avatarsPrefix(id))).toBe(0);
  });
});

describe("request guards", () => {
  it("refuses other origins, open redirects and endpoints the app does not use", async () => {
    const evil = await authFetch(new Browser(), "/sign-in/email", {
      body: { email: uniqueEmail("csrf"), password: "whatever 12345" },
      headers: {
        origin: "https://evil.example",
        "x-captcha-response": CAPTCHA,
      },
    });
    expect(evil.status).toBe(403);

    const crossSiteSignUp = await signUp(
      new Browser({ origin: "https://evil.example" }),
      {
        name: "Evil",
        email: uniqueEmail("csrf-signup"),
        password: strongPassword(),
      },
    );
    expect(crossSiteSignUp.status).toBe(403);

    const redirect = await authFetch(
      new Browser(),
      "/verify-email?token=x&callbackURL=https%3A%2F%2Fevil.example",
    );
    expect(redirect.status).toBe(403);
    const resetRedirect = await authFetch(
      new Browser(),
      "/request-password-reset",
      {
        body: { email: uniqueEmail("redirect"), redirectTo: "//evil.example" },
        headers: { "x-captcha-response": CAPTCHA },
      },
    );
    expect(resetRedirect.status).toBe(403);

    for (const [method, path] of [
      ["POST", "/sign-up/email"],
      ["GET", "/list-sessions"],
      ["POST", "/revoke-sessions"],
      ["POST", "/change-email"],
      ["GET", "/ok"],
    ] as const) {
      const response = await authFetch(new Browser(), path, {
        method,
        body: method === "POST" ? {} : undefined,
      });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });

  it("sends no email for unknown addresses", async () => {
    const unknown = uniqueEmail("no-mail");
    await authFetch(new Browser(), "/request-password-reset", {
      body: { email: unknown },
      headers: { "x-captcha-response": CAPTCHA },
    });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(await countEmails(unknown)).toBe(0);
  });
});

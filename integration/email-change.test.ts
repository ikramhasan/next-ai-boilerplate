import { and, eq, gt, like } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import {
  authEvent,
  rateLimit,
  twoFactor,
  user,
  verification,
} from "@/db/schema/auth";
import { creditGrant } from "@/db/schema/credit";
import { emailChange } from "@/db/schema/email-change";
import { gift, giftCode } from "@/db/schema/gift";
import { waitlistEntry } from "@/db/schema/waitlist";
import {
  cancelEmailChangeAction,
  resendEmailChangeCodeAction,
  startEmailChangeAction,
  verifyEmailChangeCodeAction,
} from "@/lib/auth/email-change-actions";
import {
  disableTwoFactorAction,
  regenerateBackupCodesAction,
} from "@/lib/auth/two-factor-actions";
import { GIFT_CODE_ALPHABET } from "@/lib/gifts/code";
import { giftCodeHash, previewGift, redeemGift } from "@/lib/gifts/store";
import {
  authFetch,
  Browser,
  CAPTCHA,
  clearRateLimits,
  countEmails,
  createVerifiedUser,
  deleteTestUsers,
  totp,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

/*
 * The email change (`src/lib/auth/email-change.ts`) against the real
 * database, Better Auth and Mailpit: who may start one, that both mailboxes
 * must answer, in the session that asked, and what moving the address
 * spends (sessions, reset links, waitlist invitations).
 */

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

/** Make `next/headers` answer as this browser. */
function as(browser: Browser) {
  setRequestHeaders(
    browser.headers({
      "x-app-peer-ip": "203.0.113.20",
      "user-agent": "email-change-itest",
    }),
  );
}

const CURRENT_SUBJECT = /Your code to change your/;
const NEW_SUBJECT = /Your code to confirm your new/;

/** The code in the newest matching email to `to` sent after `after`. */
async function codeFrom(to: string, subject: RegExp, after: number) {
  const mail = await waitForEmail(to, subject, { after });
  const code = mail.text.match(/^\d{6}$/m)?.[0];
  if (!code) {
    throw new Error(`No code in the email to ${to}`);
  }
  return code;
}

/** Mailpit's timestamps have second precision. */
function mark() {
  return Date.now() - 1000;
}

async function emailOf(id: string) {
  const [row] = await db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, id));
  return row;
}

async function events(userId: string, type: string) {
  return db
    .select({ id: authEvent.id })
    .from(authEvent)
    .where(and(eq(authEvent.userId, userId), eq(authEvent.type, type)));
}

async function signIn(email: string, password: string) {
  const browser = new Browser();
  const response = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  return { browser, response };
}

/** Start, and pass the current address's code. */
async function throughCurrent(account: Account, newEmail: string) {
  as(account.browser);
  const started = mark();
  const start = await startEmailChangeAction({
    newEmail,
    password: account.password,
  });
  expect(start).toEqual({
    ok: true,
    data: { kind: "code", step: { stage: "current", sentTo: account.email } },
  });
  const code = await codeFrom(account.email, CURRENT_SUBJECT, started);
  const next = mark();
  const verified = await verifyEmailChangeCodeAction({ code });
  return { verified, next };
}

describe("changing the email", () => {
  it("moves the address after both codes, and spends what hung on the old one", async () => {
    const account = await createVerifiedUser("move");
    const other = await signIn(account.email, account.password);
    expect(other.response.status).toBe(200);
    // A reset link to the old address, still unused.
    await authFetch(new Browser(), "/request-password-reset", {
      body: { email: account.email, redirectTo: "/reset-password" },
      headers: { "x-captcha-response": CAPTCHA },
    });
    const invited = await db
      .insert(waitlistEntry)
      .values({
        email: account.email,
        locale: "en",
        invitedAt: new Date(),
        inviteTokenHash: crypto.randomUUID(),
      })
      .returning({ id: waitlistEntry.id });
    expect(invited).toHaveLength(1);
    const before = await db
      .select({ id: verification.id })
      .from(verification)
      .where(eq(verification.value, account.id));
    expect(before.length).toBeGreaterThan(0);

    // A gift it redeemed, which must count for the new address too.
    const code16 = Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (byte) => GIFT_CODE_ALPHABET[byte % GIFT_CODE_ALPHABET.length],
    ).join("");
    const [present] = await db
      .insert(gift)
      .values({
        name: "Moved",
        creditMicros: 1_000_000,
        codeCount: 1,
        usesPerCode: 5,
      })
      .returning({ id: gift.id });
    await db.insert(giftCode).values({
      giftId: present?.id ?? "",
      codeHash: giftCodeHash(code16),
      hint: code16.slice(-4),
      maxUses: 5,
    });
    expect((await redeemGift(account.id, code16)).ok).toBe(true);

    const newEmail = uniqueEmail("moved");
    const { verified, next } = await throughCurrent(account, newEmail);
    expect(verified).toEqual({
      ok: true,
      data: { kind: "code", step: { stage: "new", sentTo: newEmail } },
    });
    // Nothing has moved yet.
    expect((await emailOf(account.id))?.email).toBe(account.email);

    const code = await codeFrom(newEmail, NEW_SUBJECT, next);
    const done = await verifyEmailChangeCodeAction({ code });
    expect(done).toEqual({ ok: true, data: { kind: "done", email: newEmail } });

    expect(await emailOf(account.id)).toEqual({
      email: newEmail,
      emailVerified: true,
    });
    // A stranger to the gift, as a new account on that address would be.
    expect(
      await previewGift(
        code16,
        { id: crypto.randomUUID(), email: newEmail },
        new Headers(),
      ),
    ).toEqual({ ok: false, reason: "already" });
    await db.delete(creditGrant).where(eq(creditGrant.userId, account.id));
    await db.delete(gift).where(eq(gift.id, present?.id ?? ""));
    // This device stays signed in; the other one is signed out.
    const mine = await (
      await authFetch(account.browser, "/get-session")
    ).json();
    expect(mine?.user.email).toBe(newEmail);
    expect(
      await (await authFetch(other.browser, "/get-session")).json(),
    ).toBeNull();
    // Reset links and the waitlist invitation of the old address are gone.
    expect(
      await db
        .select({ id: verification.id })
        .from(verification)
        .where(eq(verification.value, account.id)),
    ).toEqual([]);
    expect(
      await db
        .select({ id: waitlistEntry.id })
        .from(waitlistEntry)
        .where(eq(waitlistEntry.email, account.email)),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(emailChange)
        .where(eq(emailChange.userId, account.id)),
    ).toEqual([]);
    // The old address is told; the audit log has it.
    const notice = await waitForEmail(account.email, /email was changed/);
    expect(notice.text).toContain(newEmail);
    expect(await events(account.id, "email_changed")).toHaveLength(1);

    // Sign-in follows the address.
    await clearRateLimits();
    expect((await signIn(newEmail, account.password)).response.status).toBe(
      200,
    );
    expect(
      (await signIn(account.email, account.password)).response.status,
    ).toBe(401);

    // One change a day.
    as(account.browser);
    const again = await startEmailChangeAction({
      newEmail: uniqueEmail("again"),
      password: account.password,
    });
    expect(again).toMatchObject({
      ok: false,
      error: "You changed your email recently. Try again tomorrow.",
    });
  });

  it("needs the password, and sends nothing without it", async () => {
    const account = await createVerifiedUser("proof");
    const newEmail = uniqueEmail("proof-new");
    as(account.browser);
    expect(await startEmailChangeAction({ newEmail })).toMatchObject({
      ok: false,
      error: "Enter your password.",
    });
    expect(
      await startEmailChangeAction({ newEmail, password: "not the password" }),
    ).toMatchObject({ ok: false, error: "That password is not correct." });
    expect(
      await startEmailChangeAction({
        newEmail: account.email.toUpperCase(),
        password: account.password,
      }),
    ).toMatchObject({ ok: false, error: "That's already your email." });
    expect(
      await startEmailChangeAction({
        newEmail: "not-an-address",
        password: account.password,
      }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(await countEmails(newEmail)).toBe(0);
    expect(await events(account.id, "email_change_requested")).toEqual([]);

    // Anonymous and cross-origin requests are refused before anything else.
    setRequestHeaders(new Browser().headers());
    expect(
      await startEmailChangeAction({ newEmail, password: account.password }),
    ).toMatchObject({ ok: false, status: 401 });
    setRequestHeaders(
      account.browser.headers({ origin: "https://evil.example" }),
    );
    expect(
      await startEmailChangeAction({ newEmail, password: account.password }),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("limits tries at the password", async () => {
    const account = await createVerifiedUser("brute");
    as(account.browser);
    for (let index = 0; index < 5; index++) {
      await startEmailChangeAction({
        newEmail: uniqueEmail("brute-new"),
        password: `guess ${index}`,
      });
    }
    expect(
      await startEmailChangeAction({
        newEmail: uniqueEmail("brute-new"),
        password: account.password,
      }),
    ).toMatchObject({ ok: false, status: 429 });
  });

  it("ends the request after five wrong codes", async () => {
    const account = await createVerifiedUser("tries");
    as(account.browser);
    const started = mark();
    await startEmailChangeAction({
      newEmail: uniqueEmail("tries-new"),
      password: account.password,
    });
    const real = await codeFrom(account.email, CURRENT_SUBJECT, started);
    const wrong = real === "000000" ? "000001" : "000000";
    for (let index = 0; index < 4; index++) {
      expect(await verifyEmailChangeCodeAction({ code: wrong })).toMatchObject({
        ok: false,
        error: "That code isn't right.",
      });
    }
    expect(await verifyEmailChangeCodeAction({ code: wrong })).toEqual({
      ok: true,
      data: { kind: "restart", error: "Too many wrong codes. Start again." },
    });
    // The right code is worthless now.
    expect(await verifyEmailChangeCodeAction({ code: real })).toEqual({
      ok: true,
      data: { kind: "restart", error: "This request expired. Start again." },
    });
    expect((await emailOf(account.id))?.email).toBe(account.email);
  });

  it("a resend does not bring more tries", async () => {
    const account = await createVerifiedUser("resend-tries");
    as(account.browser);
    await startEmailChangeAction({
      newEmail: uniqueEmail("resend-tries-new"),
      password: account.password,
    });
    const wrong = "999999";
    for (let index = 0; index < 3; index++) {
      await verifyEmailChangeCodeAction({ code: wrong });
    }
    expect(await resendEmailChangeCodeAction({})).toMatchObject({ ok: true });
    // A resent code that happens to be 999999 would end this early: fine
    // either way, the fifth try overall ends the request.
    await verifyEmailChangeCodeAction({ code: wrong });
    expect(await verifyEmailChangeCodeAction({ code: wrong })).toEqual({
      ok: true,
      data: { kind: "restart", error: "Too many wrong codes. Start again." },
    });
  });

  it("allows five requests a day per account", async () => {
    const account = await createVerifiedUser("daily");
    as(account.browser);
    const start = () =>
      startEmailChangeAction({
        newEmail: uniqueEmail("daily-new"),
        password: account.password,
      });
    for (let index = 0; index < 5; index++) {
      expect(await start()).toMatchObject({ ok: true });
      // Leave the hourly limit on the action out of it.
      await db.delete(rateLimit).where(like(rateLimit.key, "app:action:%"));
    }
    expect(await start()).toMatchObject({
      ok: false,
      status: 429,
      error: "Too many requests today. Try again tomorrow.",
    });
  });

  it("belongs to the session that started it", async () => {
    const account = await createVerifiedUser("session");
    const second = await signIn(account.email, account.password);
    as(account.browser);
    const started = mark();
    await startEmailChangeAction({
      newEmail: uniqueEmail("session-new"),
      password: account.password,
    });
    const code = await codeFrom(account.email, CURRENT_SUBJECT, started);
    // The same user's other session cannot use it.
    as(second.browser);
    expect(await verifyEmailChangeCodeAction({ code })).toEqual({
      ok: true,
      data: { kind: "restart", error: "This request expired. Start again." },
    });
    // Nor cancel it.
    expect(await cancelEmailChangeAction({})).toEqual({ ok: true, data: null });
    expect(
      await db
        .select({ id: emailChange.id })
        .from(emailChange)
        .where(eq(emailChange.userId, account.id)),
    ).toHaveLength(1);
    // Signing out the first session cancels it.
    as(account.browser);
    await authFetch(account.browser, "/sign-out", { body: {} });
    expect(
      await db
        .select()
        .from(emailChange)
        .where(eq(emailChange.userId, account.id)),
    ).toEqual([]);
  });

  it("a resent code replaces the old one; cancelling ends it", async () => {
    const account = await createVerifiedUser("resend");
    as(account.browser);
    const started = mark();
    await startEmailChangeAction({
      newEmail: uniqueEmail("resend-new"),
      password: account.password,
    });
    const first = await codeFrom(account.email, CURRENT_SUBJECT, started);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const resent = mark();
    expect(await resendEmailChangeCodeAction({})).toMatchObject({
      ok: true,
      data: { kind: "code", step: { stage: "current" } },
    });
    const second = await codeFrom(account.email, CURRENT_SUBJECT, resent);
    if (first !== second) {
      expect(await verifyEmailChangeCodeAction({ code: first })).toMatchObject({
        ok: false,
        error: "That code isn't right.",
      });
    }
    expect(await cancelEmailChangeAction({})).toEqual({ ok: true, data: null });
    expect(await verifyEmailChangeCodeAction({ code: second })).toEqual({
      ok: true,
      data: { kind: "restart", error: "This request expired. Start again." },
    });
  });

  it("never says whether the new address has an account", async () => {
    const account = await createVerifiedUser("enum");
    const owner = await createVerifiedUser("enum-owner");
    const { verified, next } = await throughCurrent(account, owner.email);
    // The same answer as for a free address.
    expect(verified).toEqual({
      ok: true,
      data: { kind: "code", step: { stage: "new", sentTo: owner.email } },
    });
    // The address's owner gets a notice, and no code exists.
    const notice = await waitForEmail(owner.email, /tried to use this email/, {
      after: next,
    });
    expect(notice.text).not.toMatch(/^\d{6}$/m);
    expect(await verifyEmailChangeCodeAction({ code: "123456" })).toMatchObject(
      { ok: false, error: "That code isn't right." },
    );
    expect((await emailOf(account.id))?.email).toBe(account.email);
    expect((await emailOf(owner.id))?.email).toBe(owner.email);
  });

  it("treats another spelling of someone's mailbox as theirs", async () => {
    const account = await createVerifiedUser("spelling");
    const owner = await createVerifiedUser("spelling-owner");
    const variant = owner.email.replace("@", "+mine@");
    const { verified, next } = await throughCurrent(account, variant);
    expect(verified).toMatchObject({ ok: true, data: { kind: "code" } });
    await waitForEmail(variant, /tried to use this email/, { after: next });
    expect((await emailOf(account.id))?.email).toBe(account.email);
  });

  it("moves to another spelling of the account's own mailbox", async () => {
    const account = await createVerifiedUser("respell");
    const variant = account.email.replace("@", "+new@");
    const { next } = await throughCurrent(account, variant);
    const code = await codeFrom(variant, NEW_SUBJECT, next);
    expect(await verifyEmailChangeCodeAction({ code })).toEqual({
      ok: true,
      data: { kind: "done", email: variant },
    });
  });

  it("refuses a disposable address before asking for proof", async () => {
    const account = await createVerifiedUser("throwaway");
    as(account.browser);
    expect(
      await startEmailChangeAction({ newEmail: "someone@mailinator.com" }),
    ).toMatchObject({ ok: false, error: "Use a permanent email address." });
  });

  it("re-checks the address when it moves", async () => {
    const account = await createVerifiedUser("race");
    const rival = await createVerifiedUser("race-rival");
    const target = uniqueEmail("race-target");
    const { next } = await throughCurrent(account, target);
    const code = await codeFrom(target, NEW_SUBJECT, next);
    // Someone else takes the address in between.
    await db.update(user).set({ email: target }).where(eq(user.id, rival.id));
    as(account.browser);
    expect(await verifyEmailChangeCodeAction({ code })).toEqual({
      ok: true,
      data: {
        kind: "restart",
        error: "That email can't be used. Try another.",
      },
    });
    expect((await emailOf(account.id))?.email).toBe(account.email);
  });

  it("asks for the two-factor code too, without logging a sign-in", async () => {
    const account = await createVerifiedUser("totp");
    const enable = await authFetch(account.browser, "/two-factor/enable", {
      body: { password: account.password },
    });
    const { totpURI, backupCodes } = (await enable.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    await authFetch(account.browser, "/two-factor/verify-totp", {
      body: { code: totp(secret) },
    });
    // From the next millisecond: the database stamps events to the
    // microsecond, so the enrollment just logged can fall inside this
    // one (a fast machine) and would count as later.
    const since = new Date(Date.now() + 1);
    const newEmail = uniqueEmail("totp-new");
    as(account.browser);
    expect(
      await startEmailChangeAction({ newEmail, password: account.password }),
    ).toMatchObject({ ok: false, error: "Enter your authentication code." });
    expect(
      await startEmailChangeAction({
        newEmail,
        password: account.password,
        twoFactorCode: totp(secret) === "000000" ? "000001" : "000000",
      }),
    ).toMatchObject({
      ok: false,
      error: "That authentication code isn't right.",
    });
    expect(
      await startEmailChangeAction({
        newEmail,
        password: account.password,
        twoFactorCode: totp(secret),
      }),
    ).toMatchObject({ ok: true, data: { kind: "code" } });
    // A backup code works once.
    await clearRateLimits();
    const code = backupCodes[0] ?? "";
    expect(
      await startEmailChangeAction({
        newEmail,
        password: account.password,
        twoFactorCode: code,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await startEmailChangeAction({
        newEmail,
        password: account.password,
        twoFactorCode: code,
      }),
    ).toMatchObject({
      ok: false,
      error: "That authentication code isn't right.",
    });
    // The step-up checks are neither sign-ins nor an enrollment; the
    // wrong code is logged as a failed second factor.
    const logged = await db
      .select({ type: authEvent.type })
      .from(authEvent)
      .where(
        and(eq(authEvent.userId, account.id), gt(authEvent.createdAt, since)),
      );
    const types = logged.map((row) => row.type);
    expect(types).not.toContain("sign_in");
    expect(types).not.toContain("two_factor_enabled");
    expect(types).toContain("two_factor_failed");
  });

  it("cannot be skipped with the session and password alone", async () => {
    const account = await createVerifiedUser("totp-guard");
    const enable = await authFetch(account.browser, "/two-factor/enable", {
      body: { password: account.password },
    });
    const { totpURI } = (await enable.json()) as { totpURI: string };
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    expect(
      (
        await authFetch(account.browser, "/two-factor/verify-totp", {
          body: { code: totp(secret) },
        })
      ).status,
    ).toBe(200);

    // Codes are not checked over HTTP on a session with two-factor on:
    // that would be unlimited guessing.
    expect(
      (
        await authFetch(account.browser, "/two-factor/verify-totp", {
          body: { code: totp(secret) },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await authFetch(account.browser, "/two-factor/verify-backup-code", {
          body: { code: "abcde-fghij" },
        })
      ).status,
    ).toBe(403);
    // Better Auth's password-only endpoints to turn it off or mint backup
    // codes are not served.
    for (const path of [
      "/two-factor/disable",
      "/two-factor/generate-backup-codes",
    ]) {
      expect(
        (
          await authFetch(account.browser, path, {
            body: { password: account.password },
          })
        ).status,
      ).toBe(404);
    }

    // The app's actions take a code as well.
    as(account.browser);
    expect(
      await regenerateBackupCodesAction({
        password: account.password,
        code: "",
      }),
    ).toMatchObject({ ok: false, error: "Enter your authentication code." });
    expect(
      await disableTwoFactorAction({ password: account.password, code: "" }),
    ).toMatchObject({ ok: false, error: "Enter your authentication code." });
    const [enabled] = await db
      .select({ on: user.twoFactorEnabled })
      .from(user)
      .where(eq(user.id, account.id));
    expect(enabled?.on).toBe(true);

    const regenerated = await regenerateBackupCodesAction({
      password: account.password,
      code: totp(secret),
    });
    expect(regenerated).toMatchObject({ ok: true });
    expect(
      regenerated.ok ? regenerated.data.backupCodes.length : 0,
    ).toBeGreaterThan(0);

    // Turning it off: the password is checked before a backup code is
    // spent, then both are needed.
    const backup = regenerated.ok
      ? (regenerated.data.backupCodes[0] ?? "")
      : "";
    expect(
      await disableTwoFactorAction({ password: "not it", code: backup }),
    ).toMatchObject({ ok: false, error: "That password is not correct." });
    expect(
      await disableTwoFactorAction({
        password: account.password,
        code: backup,
      }),
    ).toEqual({ ok: true, data: null });
    const [disabled] = await db
      .select({ on: user.twoFactorEnabled })
      .from(user)
      .where(eq(user.id, account.id));
    expect(disabled?.on).toBe(false);
    expect(
      await db.select().from(twoFactor).where(eq(twoFactor.userId, account.id)),
    ).toEqual([]);
  });
});

describe("Better Auth's own ways to change the email", () => {
  it("are refused", async () => {
    const account = await createVerifiedUser("native");
    const newEmail = uniqueEmail("native-new");
    const change = await authFetch(account.browser, "/change-email", {
      body: { newEmail },
    });
    // Not even routed: the auth route's allowlist leaves it out.
    expect(change.status).toBe(404);
    const update = await authFetch(account.browser, "/update-user", {
      body: { email: newEmail },
    });
    expect(update.status).toBe(400);
    expect((await emailOf(account.id))?.email).toBe(account.email);
    expect(await countEmails(newEmail)).toBe(0);
  });
});

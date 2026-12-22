import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, desc, eq, like } from "drizzle-orm";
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
import { adminEvent, appSetting } from "@/db/schema/admin";
import { waitlistEntry } from "@/db/schema/waitlist";
import * as actions from "@/lib/admin/actions";
import { readAppSettings } from "@/lib/admin/enforcement";
import { confirmPassword } from "@/lib/auth/actions";
import { requireAdminApi } from "@/lib/auth/session";
import { MAX_WAITLIST_INVITES_PER_ACTION } from "@/lib/waitlist/limits";
import {
  joinWaitlist,
  mayCreateAccount,
  readInvitation,
} from "@/lib/waitlist/store";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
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

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * The waitlist against the real database, auth and mail: while sign-ups
 * are closed only an invited address creates an account, whichever way in
 * and however it is typed; invitations, resends and removals are sudo
 * admin actions written with their audit row; joining never lists an
 * address that has an account; deleting an account deletes its entry.
 */

const run$ = promisify(execFile);
const INVITE_SUBJECT = /invited/i;
const NOT_FOUND = { ok: false, status: 404, error: "Not found." };

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

let admin: Account;
let normal: Account;
let signupsBefore = true;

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
          "x-app-peer-ip": "203.0.113.11",
          "user-agent": "waitlist-itest",
        })
      : new Headers(),
  );
}

async function setSignups(open: boolean) {
  await db
    .insert(appSetting)
    .values({ id: true, signupsEnabled: open })
    .onConflictDoUpdate({
      target: appSetting.id,
      set: { signupsEnabled: open },
    });
}

async function entryOf(email: string) {
  const [row] = await db
    .select()
    .from(waitlistEntry)
    .where(eq(waitlistEntry.email, email));
  return row ?? null;
}

async function lastEvent(action: string) {
  const [row] = await db
    .select()
    .from(adminEvent)
    .where(
      and(eq(adminEvent.action, action), eq(adminEvent.actorUserId, admin.id)),
    )
    .orderBy(desc(adminEvent.createdAt), desc(adminEvent.id))
    .limit(1);
  return row ?? null;
}

/** The token in the newest invitation email to `email`. */
async function invitationToken(email: string, after: number) {
  const mail = await waitForEmail(email, INVITE_SUBJECT, { after });
  return linkFrom(mail.text, "/sign-up\\?invite=").searchParams.get("invite");
}

beforeAll(async () => {
  signupsBefore = (await readAppSettings()).signupsEnabled;
  await setSignups(true);
  await clearRateLimits();
  admin = await createVerifiedUser("waitlist-admin");
  await clearRateLimits();
  await enableTwoFactor(admin);
  normal = await createVerifiedUser("waitlist-normal");
  await clearRateLimits();
  const granted = await run$(process.execPath, [
    "scripts/admin.mts",
    "grant",
    admin.email,
  ]);
  expect(granted.stdout + granted.stderr).toMatch(/admin/i);
  as(admin);
  await unlockAdmin(admin.id);
  await requireAdminApi();
  expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
  await setSignups(false);
});

// Admin actions are rate limited per admin (30 a minute).
beforeEach(async () => {
  await clearRateLimits();
  as(admin);
});

afterAll(async () => {
  await setSignups(signupsBefore);
  await db
    .delete(waitlistEntry)
    .where(like(waitlistEntry.email, "%@itest.example.com"));
  await db
    .delete(adminEvent)
    .where(like(adminEvent.actorLabel, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("who may create an account", () => {
  it("is anyone while open; while closed only an invited address, however typed", async () => {
    const email = uniqueEmail("gate");
    await setSignups(true);
    expect(await mayCreateAccount(email)).toBe(true);
    await setSignups(false);
    expect(await mayCreateAccount(email)).toBe(false);
    expect(await mayCreateAccount(undefined)).toBe(false);

    await joinWaitlist({ email, locale: "en" });
    expect(await mayCreateAccount(email)).toBe(false);

    const entry = await entryOf(email);
    const invited = await actions.inviteWaitlistEntries({
      ids: [entry?.id ?? ""],
    });
    expect(invited).toEqual({
      ok: true,
      data: { invited: 1, emailFailed: [] },
    });
    expect(await mayCreateAccount(email)).toBe(true);
    expect(await mayCreateAccount(`  ${email.toUpperCase()} `)).toBe(true);
  });

  it("refuses a sign-up only after the captcha, and lets the invited address in", async () => {
    const stranger = uniqueEmail("stranger");
    const fields = {
      name: "Stranger",
      email: stranger,
      password: strongPassword(),
    };

    // Better Auth's own sign-up is not served: `/api/sign-up` is the way in.
    const direct = await authFetch(new Browser(), "/sign-up/email", {
      body: fields,
      headers: { "x-captcha-response": CAPTCHA },
    });
    expect(direct.status).toBe(404);

    // Without a captcha the captcha answers, not the waitlist: nothing
    // tells an invited address from another without solving one.
    const noCaptcha = await signUp(new Browser(), { ...fields, captcha: "" });
    expect(noCaptcha.status).toBe(400);
    expect(((await noCaptcha.json()) as { error: string }).error).not.toBe(
      "signups_closed",
    );

    const refused = await signUp(new Browser(), fields);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: string }).error).toBe(
      "signups_closed",
    );

    // Invited in lower case, signing up in upper case: let through.
    const guest = uniqueEmail("guest");
    await joinWaitlist({ email: guest, locale: "en" });
    const entry = await entryOf(guest);
    await actions.inviteWaitlistEntries({ ids: [entry?.id ?? ""] });
    const created = await signUp(new Browser(), {
      name: "Guest",
      email: guest.toUpperCase(),
      password: strongPassword(),
    });
    expect(created.status).toBe(200);
  });
});

describe("inviting", () => {
  it("invites a selection in one audited change, skipping addresses with an account", async () => {
    const a = uniqueEmail("invite-a");
    const b = uniqueEmail("invite-b");
    await joinWaitlist({ email: a, locale: "en" });
    await joinWaitlist({ email: b, locale: "bn" });
    // An address that has an account (inserted directly: joining skips it).
    await db
      .insert(waitlistEntry)
      .values({ email: normal.email, locale: "en" });
    const ids = await Promise.all(
      [a, b, normal.email].map(async (email) => (await entryOf(email))?.id),
    );
    const before = Date.now();
    const result = await actions.inviteWaitlistEntries({ ids });
    expect(result).toEqual({ ok: true, data: { invited: 2, emailFailed: [] } });

    expect((await entryOf(a))?.invitedAt).not.toBeNull();
    expect((await entryOf(b))?.invitedBy).toBe(admin.id);
    expect((await entryOf(normal.email))?.invitedAt).toBeNull();

    const event = await lastEvent("waitlist.invite");
    expect(event?.details).toMatchObject({ count: 2, resent: 0 });
    expect(
      [
        ...((event?.details as { emails?: string[] } | undefined)?.emails ??
          []),
      ].sort(),
    ).toEqual([a, b].sort());

    const token = await invitationToken(a, before);
    expect(await readInvitation(token)).toEqual({ email: a });
  });

  it("replaces the link on a resend: the earlier one stops filling in the form", async () => {
    const email = uniqueEmail("resend");
    await joinWaitlist({ email, locale: "en" });
    const id = (await entryOf(email))?.id ?? "";
    const first = Date.now();
    await actions.inviteWaitlistEntries({ ids: [id] });
    const oldToken = await invitationToken(email, first);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const second = Date.now();
    const resent = await actions.inviteWaitlistEntries({ ids: [id] });
    expect(resent.ok).toBe(true);
    const newToken = await invitationToken(email, second);
    expect(newToken).not.toBe(oldToken);
    expect(await readInvitation(oldToken)).toBeNull();
    expect(await readInvitation(newToken)).toEqual({ email });
    expect((await lastEvent("waitlist.invite"))?.details).toMatchObject({
      count: 1,
      resent: 1,
    });
  });

  it("refuses an address that has an account, typed or selected, and too many at once", async () => {
    const selected = await actions.inviteWaitlistEntries({
      ids: [(await entryOf(normal.email))?.id ?? ""],
    });
    expect(selected).toMatchObject({
      ok: false,
      status: 400,
      error: "That address already has an account.",
    });
    const typed = await actions.inviteWaitlistEmail({
      email: normal.email.toUpperCase(),
    });
    expect(typed).toMatchObject({
      ok: false,
      status: 400,
      error: "That address already has an account.",
    });
    const tooMany = await actions.inviteWaitlistEntries({
      ids: Array.from({ length: MAX_WAITLIST_INVITES_PER_ACTION + 1 }, () =>
        crypto.randomUUID(),
      ),
    });
    expect(tooMany).toMatchObject({
      ok: false,
      status: 400,
      error: `Invite at most ${MAX_WAITLIST_INVITES_PER_ACTION} at once.`,
    });
  });

  it("adds and invites a typed address in the admin's language", async () => {
    const email = uniqueEmail("typed");
    const result = await actions.inviteWaitlistEmail({ email });
    expect(result).toEqual({ ok: true, data: { invited: 1, emailFailed: [] } });
    const entry = await entryOf(email);
    expect(entry?.invitedAt).not.toBeNull();
    expect(entry?.locale).toBe("en");
  });
});

describe("removing", () => {
  it("is audited, and the address can no longer create an account", async () => {
    const email = uniqueEmail("remove");
    await joinWaitlist({ email, locale: "en" });
    const id = (await entryOf(email))?.id ?? "";
    await actions.inviteWaitlistEntries({ ids: [id] });
    expect(await mayCreateAccount(email)).toBe(true);

    expect(await actions.removeWaitlistEntry({ id })).toEqual({
      ok: true,
      data: { removed: true },
    });
    expect(await entryOf(email)).toBeNull();
    expect(await mayCreateAccount(email)).toBe(false);
    expect((await lastEvent("waitlist.remove"))?.details).toEqual({
      email,
      wasInvited: true,
    });
    expect(await actions.removeWaitlistEntry({ id })).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

describe("joining", () => {
  it("never lists an address that already has an account", async () => {
    const before = await entryOf(normal.email);
    await db.delete(waitlistEntry).where(eq(waitlistEntry.email, normal.email));
    await joinWaitlist({ email: normal.email.toUpperCase(), locale: "en" });
    expect(await entryOf(normal.email)).toBeNull();
    if (before) {
      await db
        .insert(waitlistEntry)
        .values({ email: normal.email, locale: "en" });
    }
  });
});

describe("deleting an account", () => {
  it("deletes its waitlist entry", async () => {
    await setSignups(true);
    const leaving = await createVerifiedUser("waitlist-leaving");
    await setSignups(false);
    await db
      .insert(waitlistEntry)
      .values({ email: leaving.email, locale: "en" });
    const deleted = await authFetch(leaving.browser, "/delete-user", {
      body: { password: leaving.password },
    });
    expect(deleted.status).toBe(200);
    expect(await entryOf(leaving.email)).toBeNull();
  });
});

describe("everyone but a full admin", () => {
  it("gets the ordinary 404 result from every waitlist action", async () => {
    const entry = await entryOf(normal.email);
    for (const who of [null, normal]) {
      as(who);
      expect(
        await actions.inviteWaitlistEntries({ ids: [entry?.id ?? ""] }),
      ).toEqual(NOT_FOUND);
      expect(
        await actions.inviteWaitlistEmail({ email: uniqueEmail("x") }),
      ).toEqual(NOT_FOUND);
      expect(
        await actions.removeWaitlistEntry({ id: entry?.id ?? "" }),
      ).toEqual(NOT_FOUND);
    }
  });
});

describe("email domain rules", () => {
  const domain = `itest-${crypto.randomUUID().slice(0, 8)}.example.org`;

  it("are changed by admins only, each change in the audit log", async () => {
    as(normal);
    expect(
      await actions.setEmailDomainRule({ domain, rule: "block" }),
    ).toMatchObject(NOT_FOUND);
    expect(await actions.removeEmailDomainRule({ domain })).toMatchObject(
      NOT_FOUND,
    );

    as(admin);
    expect(
      await actions.setEmailDomainRule({ domain: "nonsense", rule: "block" }),
    ).toMatchObject({ ok: false, status: 400 });
    expect(
      await actions.setEmailDomainRule({
        domain: `@${domain.toUpperCase()}`,
        rule: "block",
      }),
    ).toEqual({ ok: true, data: { domain, rule: "block" } });
    expect((await lastEvent("email_domain.set"))?.details).toEqual({
      domain,
      rule: "block",
      previousRule: null,
    });
    // An address there could not sign up, so it is not invited either.
    expect(
      await actions.inviteWaitlistEmail({ email: `someone@${domain}` }),
    ).toMatchObject({ ok: false, status: 400 });

    expect(await actions.removeEmailDomainRule({ domain })).toMatchObject({
      ok: true,
    });
    expect((await lastEvent("email_domain.remove"))?.details).toEqual({
      domain,
      rule: "block",
    });
    expect(await actions.removeEmailDomainRule({ domain })).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

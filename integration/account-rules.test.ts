import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting, emailDomainRule } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { waitlistEntry } from "@/db/schema/waitlist";
import { accountOfMailbox } from "@/lib/auth/account-rules";
import { getAuth } from "@/lib/auth/auth";
import { isEmailDomainRefused } from "@/lib/auth/email-domains";
import { mailboxOf } from "@/lib/auth/mailbox";
import { joinWaitlist } from "@/lib/waitlist/store";
import {
  authFetch,
  BASE,
  Browser,
  CAPTCHA,
  clearRateLimits,
  countEmails,
  signUp,
  strongPassword,
  waitForEmail,
} from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/*
 * Who may have an account, against the real database, auth and mail: one
 * account per mailbox however it is spelled, no disposable addresses, and
 * nobody learns from the answers who has an account.
 */

const EXISTS = /already have a/i;
const CONFIRM = /Confirm your email/;
const id = crypto.randomUUID().slice(0, 8);
const RULE_DOMAIN = `rule-${id}.example.org`;
const emails: string[] = [];

/** A Gmail address nobody has (mail stays in the local catcher). */
function gmail(label: string) {
  const email = `itest.${label}.${id}@gmail.com`;
  emails.push(email);
  return email;
}

function spelled(email: string) {
  const other = `${email.split("@")[0]?.replaceAll(".", "")}+again@googlemail.com`;
  emails.push(other);
  return other;
}

function join(email: string) {
  return signUp(new Browser(), {
    name: "Rule Test",
    email,
    password: strongPassword(),
  });
}

async function accountsAt(email: string) {
  return db
    .select({ email: user.email })
    .from(user)
    .where(sql`mailbox_of(${user.email}) = ${mailboxOf(email)}`);
}

beforeAll(clearRateLimits);
beforeEach(clearRateLimits);

afterAll(async () => {
  await db.transaction(async (tx) => {
    await tx.delete(user).where(inArray(user.email, emails));
    await tx.execute(
      sql`delete from revenue_archive_account where deleted_at = now()`,
    );
  });
  await db.delete(waitlistEntry).where(inArray(waitlistEntry.email, emails));
  await db
    .delete(emailDomainRule)
    .where(eq(emailDomainRule.domain, RULE_DOMAIN));
  await clearRateLimits();
  await closeDb();
});

it("has the same rule in the database and the code", async () => {
  for (const email of [
    "Sara.Khan+x@Gmail.com",
    "s.a.r.a@googlemail.com",
    "sara.khan@company.com",
    "sara+a+b@outlook.com",
    "+sara@example.com",
    " padded@example.com ",
    "a.b@mail.gmail.com",
    '"odd@name"@gmail.com',
    "no-at-sign",
  ]) {
    const result = await db.execute<{ mailbox: string }>(
      sql`select mailbox_of(${email}) as mailbox`,
    );
    expect(result.rows[0]?.mailbox, email).toBe(mailboxOf(email));
  }
});

it("answers another spelling like a new address, and tells only the owner", async () => {
  const email = gmail("variant");
  const first = await join(email);
  const firstBody = await first.json();
  await waitForEmail(email, CONFIRM);

  const other = spelled(email);
  const second = await join(other);
  expect(second.status).toBe(first.status);
  expect(await second.json()).toEqual(firstBody);
  expect(await accountsAt(email)).toEqual([{ email }]);
  const notice = await waitForEmail(email, EXISTS);
  expect(notice.text).toContain(email);
  expect(notice.text).toContain(`${BASE}/sign-in`);
  expect(await countEmails(other)).toBe(0);
});

it("sends the same notice for the same spelling, at most three a day", async () => {
  const email = gmail("exact");
  await join(email);
  await waitForEmail(email, CONFIRM);
  const before = await countEmails(email);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    // Only the sign-up limits: the notices' own limit is what is tested.
    await db.execute(
      sql`delete from rate_limit where key not like '%account-exists%'`,
    );
    expect((await join(email)).status).toBe(200);
  }
  await waitForEmail(email, EXISTS);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect((await countEmails(email)) - before).toBe(3);
});

it("shares the sign-up limit between spellings", async () => {
  const email = gmail("limit");
  const [local] = email.split("@");
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const spelling = `${local}+${attempt}@gmail.com`;
    emails.push(spelling);
    statuses.push((await join(spelling)).status);
  }
  expect(statuses).toEqual([200, 200, 200, 429]);
});

it("creates one account when two spellings sign up at once", async () => {
  const email = gmail("race");
  await Promise.all([join(email), join(spelled(email))]);
  expect(await accountsAt(email)).toHaveLength(1);
});

it("lets the owner take back a mailbox a stranger signed up with", async () => {
  const email = gmail("squat");
  await join(email);
  const browser = new Browser();
  const headers = { "x-captcha-response": CAPTCHA };
  await authFetch(browser, "/request-password-reset", {
    body: { email },
    headers,
  });
  const mail = await waitForEmail(email, /Reset your/);
  const token = new URL(
    mail.text.match(/https?:\/\/\S*reset-password\S*/)?.[0] ?? "",
  ).searchParams.get("token");
  const password = strongPassword();
  const reset = await authFetch(browser, "/reset-password", {
    body: { token, newPassword: password },
  });
  expect(reset.status).toBe(200);
  const before = await countEmails(email);
  const signIn = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers,
  });
  // Right password, unconfirmed: a new confirmation link is on its way.
  expect(signIn.status).toBe(403);
  await vi.waitFor(async () =>
    expect(await countEmails(email)).toBeGreaterThan(before),
  );
});

it("keeps accounts from before the rule, and the mailbox field to itself", async () => {
  const email = gmail("legacy");
  const twin = spelled(email);
  const [older] = await db
    .insert(user)
    .values({ name: "Older", email })
    .returning();
  await expect(
    db.insert(user).values({ name: "Twin", email: twin }),
  ).rejects.toThrow();
  // As the migration leaves a second account of one mailbox.
  await db
    .update(user)
    .set({ mailbox: null })
    .where(eq(user.id, older?.id ?? ""));
  await db.insert(user).values({ name: "Twin", email: twin });
  await db
    .update(user)
    .set({ name: "Still works" })
    .where(eq(user.id, older?.id ?? ""));
  expect((await accountOfMailbox(email))?.email).toBeDefined();
  const found = await (
    await getAuth().$context
  ).internalAdapter.findUserByEmail(twin);
  expect(found?.user).not.toHaveProperty("mailbox");
});

it("refuses a disposable address, with or without an account", async () => {
  const known = `itest-${id}@mailinator.com`;
  emails.push(known);
  await db.insert(user).values({ name: "Old", email: known });
  const answers = await Promise.all(
    [known, `itest-new-${id}@sub.mailinator.com`].map(async (email) => {
      const response = await join(email);
      return { status: response.status, body: await response.json() };
    }),
  );
  expect(answers[0]).toEqual(answers[1]);
  expect(answers[0]).toMatchObject({
    status: 400,
    body: { error: "disposable_email", field: "email" },
  });
});

it("follows an admin's rule over the list, the most specific first", async () => {
  await db
    .insert(emailDomainRule)
    .values({ domain: RULE_DOMAIN, rule: "block" });
  expect(await isEmailDomainRefused(`a@${RULE_DOMAIN}`)).toBe(true);
  expect(await isEmailDomainRefused(`a@mail.${RULE_DOMAIN}`)).toBe(true);
  expect(await isEmailDomainRefused(`a@not${RULE_DOMAIN}`)).toBe(false);
  const child = `mail.${RULE_DOMAIN}`;
  await db.insert(emailDomainRule).values({ domain: child, rule: "allow" });
  try {
    expect(await isEmailDomainRefused(`a@x.${child}`)).toBe(false);
    expect(await isEmailDomainRefused(`a@${RULE_DOMAIN}`)).toBe(true);
  } finally {
    await db.delete(emailDomainRule).where(eq(emailDomainRule.domain, child));
  }
});

it("keeps both off the waitlist", async () => {
  const email = gmail("waitlist");
  await db.insert(user).values({ name: "Has One", email });
  const other = spelled(email);
  await joinWaitlist({ email: other, locale: "en" });
  expect(
    await db.select().from(waitlistEntry).where(eq(waitlistEntry.email, other)),
  ).toHaveLength(0);

  const [before] = await db
    .select({ on: appSetting.signupsEnabled })
    .from(appSetting);
  const setSignups = (signupsEnabled: boolean) =>
    db
      .insert(appSetting)
      .values({ id: true, signupsEnabled })
      .onConflictDoUpdate({ target: appSetting.id, set: { signupsEnabled } });
  await setSignups(false);
  try {
    const body = JSON.stringify({
      email: `itest-${id}@yopmail.com`,
      captcha: CAPTCHA,
    });
    const { POST } = await import("@/app/api/waitlist/route");
    const response = await POST(
      new Request(`${BASE}/api/waitlist`, {
        method: "POST",
        body,
        headers: new Browser().headers({
          "content-type": "application/json",
          "content-length": String(body.length),
        }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "disposable_email" });
  } finally {
    await setSignups(before?.on ?? true);
  }
});

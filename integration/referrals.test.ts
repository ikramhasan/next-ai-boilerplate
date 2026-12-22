import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { appSetting, userBan } from "@/db/schema/admin";
import { user } from "@/db/schema/auth";
import { signupCreditClaim } from "@/db/schema/credit";
import { referral } from "@/db/schema/referral";
import { waitlistEntry } from "@/db/schema/waitlist";
import { env } from "@/env";
import { getCreditBalance } from "@/lib/credits/balance";
import { claimMovedMailbox } from "@/lib/credits/mailbox-claim";
import { signupClaimHashes } from "@/lib/credits/signup-claim";
import { inviteByEmail } from "@/lib/referrals/invites";
import {
  claimReferral,
  getReferralCode,
  listReferrals,
  lookUpReferrer,
  recordReferral,
} from "@/lib/referrals/store";
import { joinWaitlist } from "@/lib/waitlist/store";
import {
  authFetch,
  Browser,
  CAPTCHA,
  clearRateLimits,
  linkFrom,
  signUp,
  strongPassword,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/*
 * Who invited whom, against the real database and sign-up: every way a code
 * arrives, and everyone it must not count for.
 */

const LABEL = "referral";
const emails: string[] = [];
let referrerId = "";
let code = "";

function fresh(label: string) {
  const email = uniqueEmail(`${LABEL}-${label}`);
  emails.push(email);
  return email;
}

async function setReferrals(referralsEnabled: boolean) {
  await db
    .insert(appSetting)
    .values({ id: true, referralsEnabled })
    .onConflictDoUpdate({ target: appSetting.id, set: { referralsEnabled } });
}

async function seedUser(email: string, name = "Seed") {
  const [row] = await db
    .insert(user)
    .values({ name, email, emailVerified: true })
    .returning({ id: user.id });
  return row?.id ?? "";
}

/** Who invited the account at `email`; undefined when nobody. */
async function inviterOf(email: string) {
  const [row] = await db
    .select({ referrerId: referral.referrerId })
    .from(referral)
    .innerJoin(user, eq(user.id, referral.inviteeId))
    .where(eq(user.email, email));
  return row?.referrerId;
}

async function join(email: string, cookie?: string) {
  const browser = new Browser();
  if (cookie) {
    browser.cookies.set("app.invite", cookie);
  }
  return signUp(browser, {
    name: "Invitee",
    email,
    password: strongPassword(),
  });
}

const carrying = (value: string) =>
  new Headers({ cookie: `app.invite=${value}` });

beforeAll(async () => {
  await setReferrals(true);
  referrerId = await seedUser(fresh("sara"), "Sara Khan");
  code = await getReferralCode(referrerId);
});
beforeEach(clearRateLimits);

afterAll(async () => {
  await setReferrals(true);
  await db.delete(user).where(like(user.email, `itest-${LABEL}-%`));
  await db.delete(waitlistEntry).where(inArray(waitlistEntry.email, emails));
  await db.delete(signupCreditClaim).where(
    inArray(
      signupCreditClaim.emailHash,
      emails.flatMap((email) =>
        signupClaimHashes(email, env.BETTER_AUTH_SECRET),
      ),
    ),
  );
  await clearRateLimits();
  await closeDb();
});

it("gives a user one code, however many ask at once", async () => {
  const id = await seedUser(fresh("codes"));
  const codes = await Promise.all(
    Array.from({ length: 6 }, () => getReferralCode(id)),
  );
  expect(new Set(codes).size).toBe(1);
  expect(codes[0]).toMatch(/^[2-9A-Z]{8}$/);
  expect(codes[0]).not.toBe(code);
});

it("shows a visitor the first name and nothing else of the inviter", async () => {
  expect(await lookUpReferrer(code.toLowerCase(), new Headers())).toEqual({
    id: referrerId,
    firstName: "Sara",
  });
  expect(await lookUpReferrer("22222222", new Headers())).toBeNull();
});

it("records an email sign-up from an invite link", async () => {
  const email = fresh("link");
  expect((await join(email, code)).status).toBe(200);
  expect(await inviterOf(email)).toBe(referrerId);
});

it("signs up without a referral on a code nobody has", async () => {
  const email = fresh("nobody");
  expect((await join(email, "22222222")).status).toBe(200);
  expect(await inviterOf(email)).toBeUndefined();
});

it("uses the waitlist's code when the browser has none", async () => {
  const email = fresh("waitlist");
  await joinWaitlist({ email, locale: "en", referralCode: code });
  expect((await join(email)).status).toBe(200);
  expect(await inviterOf(email)).toBe(referrerId);
});

it("counts nobody who had an account before", async () => {
  const email = fresh("returning");
  const first = await seedUser(email);
  await getCreditBalance(first);
  await db.delete(user).where(eq(user.id, first));
  const again = await seedUser(email);
  await recordReferral(
    { id: again, email, emailVerified: true },
    carrying(code),
  );
  expect(await inviterOf(email)).toBeUndefined();
});

it("counts neither address of an account that moved", async () => {
  const [from, to] = [fresh("moved-from"), fresh("moved-to")];
  const id = await seedUser(from);
  await getCreditBalance(id);
  await db.transaction((tx) => claimMovedMailbox(tx, id, to));
  await db.delete(user).where(eq(user.id, id));
  for (const email of [from, to]) {
    const again = await seedUser(email);
    await recordReferral(
      { id: again, email, emailVerified: true },
      carrying(code),
    );
    expect(await inviterOf(email)).toBeUndefined();
    expect((await getCreditBalance(again)).grantedMicros).toBe(0);
  }
});

it("lets an account that moved before its first credits still have them", async () => {
  const [from, to] = [fresh("early-from"), fresh("early-to")];
  const id = await seedUser(from);
  await db.transaction((tx) => claimMovedMailbox(tx, id, to));
  await db.update(user).set({ email: to }).where(eq(user.id, id));
  expect((await getCreditBalance(id)).grantedMicros).toBeGreaterThan(0);
});

it("keeps the first inviter, and never the account itself", async () => {
  const other = await getReferralCode(await seedUser(fresh("other")));
  const email = fresh("twice");
  const id = await seedUser(email);
  await recordReferral(
    { id, email, emailVerified: true },
    carrying(await getReferralCode(id)),
  );
  expect(await inviterOf(email)).toBeUndefined();
  await recordReferral({ id, email, emailVerified: true }, carrying(code));
  await recordReferral({ id, email, emailVerified: true }, carrying(other));
  expect(await inviterOf(email)).toBe(referrerId);
});

it("ignores a suspended inviter, and everyone while switched off", async () => {
  const banned = await seedUser(fresh("banned"));
  const bannedCode = await getReferralCode(banned);
  await db.insert(userBan).values({ userId: banned, reason: "test" });
  expect(await lookUpReferrer(bannedCode, new Headers())).toBeNull();

  const email = fresh("off");
  const id = await seedUser(email);
  await recordReferral(
    { id, email, emailVerified: true },
    carrying(bannedCode),
  );
  await setReferrals(false);
  try {
    expect(await lookUpReferrer(code, new Headers())).toBeNull();
    await recordReferral({ id, email, emailVerified: true }, carrying(code));
  } finally {
    await setReferrals(true);
  }
  expect(await inviterOf(email)).toBeUndefined();
});

it("keeps the row for one side when the other deletes their account", async () => {
  const inviter = await seedUser(fresh("leaver"));
  const email = fresh("stays");
  const id = await seedUser(email);
  await recordReferral(
    { id, email, emailVerified: true },
    carrying(await getReferralCode(inviter)),
  );
  await db.delete(user).where(eq(user.id, inviter));
  expect(await inviterOf(email)).toBeNull();
});

it("shows an inviter nobody who has not confirmed their address", async () => {
  // The probe: sign up as someone else through one's own link, and look.
  const unused = fresh("probe-unused");
  const member = fresh("probe-member");
  const former = fresh("probe-former");
  await getCreditBalance(await seedUser(member));
  const gone = await seedUser(former);
  await getCreditBalance(gone);
  await db.delete(user).where(eq(user.id, gone));
  const prober = await seedUser(fresh("prober"));
  const proberCode = await getReferralCode(prober);
  for (const email of [unused, member, former]) {
    await inviteByEmail(
      { id: prober, name: "Prober", email: "prober@itest.example.com" },
      email,
      "en",
    );
    await clearRateLimits();
    expect((await join(email, proberCode)).status).toBe(200);
  }
  const seen = await listReferrals(prober);
  expect(seen.map((row) => [row.email, row.state]).sort()).toEqual(
    [unused, member, former].map((email) => [email, "invited"]).sort(),
  );

  // Its owner follows the link in the email: now they have joined.
  const mail = await waitForEmail(unused, /Confirm your email/);
  const link = linkFrom(mail.text, "/api/auth/verify-email");
  await authFetch(
    new Browser(),
    `${link.pathname.replace("/api/auth", "")}${link.search}`,
  );
  const after = await listReferrals(prober);
  expect(after).toHaveLength(3);
  expect(after.filter((row) => row.state === "joined")).toMatchObject([
    { name: "Invitee" },
  ]);
});

it("is not fooled by a returning person who claims before anything else", async () => {
  const email = fresh("claim-returning");
  const first = await seedUser(email);
  await getCreditBalance(first);
  await db.delete(user).where(eq(user.id, first));
  // No balance read yet: no sign-up grant says they were here before.
  const again = await seedUser(email);
  expect(await claimReferral({ id: again, email }, code, new Headers())).toBe(
    false,
  );
});

it("does not limit visitors it cannot tell apart as if they were one", async () => {
  for (let look = 0; look < 65; look += 1) {
    expect(await lookUpReferrer(code, new Headers())).not.toBeNull();
  }
});

it("forgets the invite once someone signs in, not at sign-up", async () => {
  const browser = new Browser();
  browser.cookies.set("app.invite", code);
  const email = fresh("cookie");
  const password = strongPassword();
  await signUp(browser, { name: "Cookie", email, password });
  expect(browser.cookies.get("app.invite")).toBe(code);
  await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.email, email));
  const signIn = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  expect(signIn.status).toBe(200);
  expect(browser.cookies.has("app.invite")).toBe(false);
});

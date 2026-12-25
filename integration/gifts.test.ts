import { and, eq, inArray, like, sql } from "drizzle-orm";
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
import { adminEvent } from "@/db/schema/admin";
import { session, user } from "@/db/schema/auth";
import { creditGrant } from "@/db/schema/credit";
import { gift, giftClaim, giftCode } from "@/db/schema/gift";
import { env } from "@/env";
import * as actions from "@/lib/admin/actions";
import { listGifts } from "@/lib/admin/gifts";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { type AdminContext, requireAdminApi } from "@/lib/auth/session";
import { readCreditBalance } from "@/lib/credits/balance";
import { redeemGiftAction } from "@/lib/gifts/actions";
import { GIFT_LOOKUPS_PER_IP } from "@/lib/gifts/limits";
import {
  claimMovedGifts,
  giftCodeHash,
  previewGift,
  redeemGift,
} from "@/lib/gifts/store";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
  uniqueEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));
// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 });

/*
 * Gift codes against the real database: what an admin may make, and that
 * nobody gets a gift twice or past its limit, however they try.
 */

const LABEL = "gift";
const C = MICRO_CREDITS_PER_CREDIT;
type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

let root: Account;
let plain: Account;
let admin: AdminContext;
const made: string[] = [];

function as(account: Account | null) {
  setRequestHeaders(
    account
      ? account.browser.headers({
          "x-app-peer-ip": "203.0.113.41",
          origin: new URL(env.BETTER_AUTH_URL).origin,
        })
      : new Headers(),
  );
}

async function person(label: string, email = uniqueEmail(`${LABEL}-${label}`)) {
  const [row] = await db
    .insert(user)
    .values({ name: "Person", email, emailVerified: true })
    .returning({ id: user.id });
  return { id: row?.id ?? "", email };
}

async function make(input: Record<string, unknown> = {}) {
  as(root);
  const result = await actions.createGift({
    name: "Launch",
    kind: "shared",
    credits: 500,
    people: 100,
    lastDay: null,
    ...input,
  });
  if (!result.ok) {
    throw new Error(result.error);
  }
  made.push(result.data.id);
  return {
    id: result.data.id,
    codes: result.data.codes,
    code: result.data.codes[0] ?? "",
  };
}

const usesOf = async (id: string) =>
  (
    await db
      .select({ uses: giftCode.uses })
      .from(giftCode)
      .where(eq(giftCode.giftId, id))
  ).reduce((sum, row) => sum + row.uses, 0);

const reasonOf = async (redeeming: ReturnType<typeof redeemGift>) => {
  const result = await redeeming;
  return result.ok ? "ok" : result.reason;
};

beforeAll(async () => {
  [root, plain] = await Promise.all([
    createVerifiedUser(`${LABEL}-root`),
    createVerifiedUser(`${LABEL}-plain`),
  ]);
  const enable = await authFetch(root.browser, "/two-factor/enable", {
    body: { password: root.password },
  });
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  await authFetch(root.browser, "/two-factor/verify-totp", {
    body: { code: totp(secret) },
  });
  await db.execute(
    sql`insert into admin (user_id, granted_by) values (${root.id}, 'itest')`,
  );
  as(root);
  await unlockAdmin(root.id);
  await db
    .update(session)
    .set({ reauthenticatedAt: new Date() })
    .where(eq(session.userId, root.id));
  admin = await requireAdminApi();
});
beforeEach(clearRateLimits);

afterAll(async () => {
  await db.delete(user).where(like(user.email, `itest-${LABEL}-%`));
  if (made.length > 0) {
    await db.delete(gift).where(inArray(gift.id, made));
  }
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("redeeming", () => {
  it("adds the credits once, however often one person asks at once", async () => {
    const { id, code } = await make();
    const who = await person("once");
    const before = (await readCreditBalance(who.id)).remainingMicros;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => reasonOf(redeemGift(who.id, code))),
    );
    expect(results.sort()).toEqual([
      "already",
      "already",
      "already",
      "already",
      "ok",
    ]);
    expect((await readCreditBalance(who.id)).remainingMicros - before).toBe(
      500 * C,
    );
    expect(await usesOf(id)).toBe(1);
  });

  it("never gives more than its limit to people who come at once", async () => {
    const { id, code } = await make({ people: 3 });
    const people = await Promise.all(
      Array.from({ length: 10 }, (_, index) => person(`rush-${index}`)),
    );
    const results = await Promise.all(
      people.map((who) => reasonOf(redeemGift(who.id, code))),
    );
    expect(results.filter((result) => result === "ok")).toHaveLength(3);
    expect(results.filter((result) => result === "unusable")).toHaveLength(7);
    expect(await usesOf(id)).toBe(3);
    // Those refused hold no claim: more uses would still be theirs.
    const claims = await db
      .select()
      .from(giftClaim)
      .where(eq(giftClaim.giftId, id));
    expect(claims).toHaveLength(3);
  });

  it("is once per person for a whole batch", async () => {
    const { codes } = await make({ kind: "single", people: 3 });
    expect(new Set(codes).size).toBe(3);
    const [first = "", second = ""] = codes;
    const [one, two] = await Promise.all([
      person("batch-1"),
      person("batch-2"),
    ]);
    expect(await reasonOf(redeemGift(one.id, first))).toBe("ok");
    expect(await reasonOf(redeemGift(one.id, second))).toBe("already");
    expect(await reasonOf(redeemGift(two.id, first))).toBe("unusable");
    expect(await reasonOf(redeemGift(two.id, second))).toBe("ok");
  });

  it("gives nothing to a new account on a mailbox that had it", async () => {
    const { code } = await make();
    const email = uniqueEmail(`${LABEL}-again`);
    const first = await person("again", email);
    expect(await reasonOf(redeemGift(first.id, code))).toBe("ok");
    await db.delete(user).where(eq(user.id, first.id));
    const again = await person("again", email.replace("@", "+two@"));
    expect(await previewGift(code, again, new Headers())).toEqual({
      ok: false,
      reason: "already",
    });
    expect(await reasonOf(redeemGift(again.id, code))).toBe("already");
  });

  it("follows an account to its new address", async () => {
    const { code } = await make();
    const mover = await person("mover");
    await redeemGift(mover.id, code);
    const next = uniqueEmail(`${LABEL}-moved`);
    await db.transaction((tx) => claimMovedGifts(tx, mover.id, next));
    await db.delete(user).where(eq(user.id, mover.id));
    const [atNew, atOld] = await Promise.all([
      person("moved", next),
      person("mover", mover.email),
    ]);
    expect(await reasonOf(redeemGift(atNew.id, code))).toBe("already");
    expect(await reasonOf(redeemGift(atOld.id, code))).toBe("already");
  });

  it("answers the same to every code that gives nothing", async () => {
    const who = await person("dead");
    const [ended, expired, usedUp] = await Promise.all([
      make(),
      make(),
      make({ people: 1 }),
    ]);
    await actions.endGift({ id: ended.id });
    await db
      .update(gift)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(gift.id, expired.id));
    await redeemGift((await person("dead-other")).id, usedUp.code);
    for (const code of [
      ended.code,
      expired.code,
      usedUp.code,
      "2222222222222222",
      "nope",
      null,
    ]) {
      expect(await redeemGift(who.id, code)).toEqual({
        ok: false,
        reason: "unusable",
      });
      expect(await previewGift(code, null, new Headers())).toEqual({
        ok: false,
        reason: "unusable",
      });
    }
  });

  it("refuses the admin who made it, and an unconfirmed address", async () => {
    const { code } = await make();
    expect(await reasonOf(redeemGift(root.id, code))).toBe("own");
    const who = await person("unconfirmed");
    await db
      .update(user)
      .set({ emailVerified: false })
      .where(eq(user.id, who.id));
    expect(await reasonOf(redeemGift(who.id, code))).toBe("unusable");
  });

  it("shows what a code is worth without redeeming it", async () => {
    const { id, code } = await make();
    expect(await previewGift(code.toLowerCase(), null, new Headers())).toEqual({
      ok: true,
      creditMicros: 500 * C,
    });
    expect(await usesOf(id)).toBe(0);
  });

  it("says it is busy, not that a good code is bad, past the address's limit", async () => {
    const { code } = await make();
    const headers = new Headers({ "x-app-peer-ip": "203.0.113.42" });
    expect((await previewGift(code, null, headers)).ok).toBe(true);
    await db.execute(
      sql`update rate_limit set count = ${GIFT_LOOKUPS_PER_IP.max} where key = 'app:gift-code:203.0.113.42'`,
    );
    expect(await previewGift(code, null, headers)).toEqual({
      ok: false,
      reason: "busy",
    });
  });

  it("stops an account that keeps guessing, even at a good code", async () => {
    const { code } = await make();
    as(plain);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(
        await redeemGiftAction({ code: "2222222222222222" }),
      ).toMatchObject({ ok: false, status: 400 });
    }
    expect(await redeemGiftAction({ code })).toMatchObject({
      ok: false,
      status: 429,
    });
    await clearRateLimits();
    expect(await redeemGiftAction({ code })).toEqual({
      ok: true,
      data: { creditMicros: 500 * C },
    });
  });
});

describe("the database on its own", () => {
  it("refuses a second grant, a second claim and one use too many", async () => {
    const { id, code } = await make({ people: 1 });
    const who = await person("raw");
    await redeemGift(who.id, code);
    const [grant] = await db
      .select()
      .from(creditGrant)
      .where(and(eq(creditGrant.userId, who.id), eq(creditGrant.giftId, id)));
    expect(grant).toMatchObject({ kind: "gift", note: "Launch" });
    await expect(
      db.insert(creditGrant).values({ ...grant, id: undefined } as never),
    ).rejects.toThrow();
    const [claim] = await db
      .select()
      .from(giftClaim)
      .where(eq(giftClaim.giftId, id));
    await expect(db.insert(giftClaim).values(claim as never)).rejects.toThrow();
    await expect(
      db.update(giftCode).set({ uses: 2 }).where(eq(giftCode.giftId, id)),
    ).rejects.toThrow();
  });
});

describe("the admin's side", () => {
  it("returns the codes once and keeps only their hash", async () => {
    const { id, code } = await make();
    expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{16}$/);
    const [stored] = await db
      .select()
      .from(giftCode)
      .where(eq(giftCode.giftId, id));
    expect(stored).toMatchObject({
      codeHash: giftCodeHash(code),
      hint: code.slice(-4),
    });
    const [event] = await db
      .select()
      .from(adminEvent)
      .where(sql`${adminEvent.details}->>'giftId' = ${id}`);
    expect(event).toMatchObject({ action: "gift.create" });
    const list = await listGifts(admin, { page: 1, pageSize: 100 });
    expect(JSON.stringify([stored, event, list])).not.toContain(code);
  });

  it("ends a gift once, with its audit row", async () => {
    const { id, code } = await make();
    await redeemGift((await person("before-end")).id, code);
    expect(await actions.endGift({ id })).toEqual({
      ok: true,
      data: { ended: true },
    });
    expect(await actions.endGift({ id })).toEqual({
      ok: true,
      data: { ended: false },
    });
    const events = await db
      .select()
      .from(adminEvent)
      .where(
        and(
          eq(adminEvent.action, "gift.end"),
          sql`${adminEvent.details}->>'giftId' = ${id}`,
        ),
      );
    expect(events).toHaveLength(1);
    expect(events[0]?.details).toMatchObject({ used: 1, total: 100 });
  });

  it("lists how much of each is used, and how it stands", async () => {
    const [shared, batch, full, late, ended] = await Promise.all([
      make({ name: "Listed shared" }),
      make({ name: "Listed batch", kind: "single", people: 4 }),
      make({ name: "Listed full", people: 1 }),
      make({ name: "Listed late" }),
      make({ name: "Listed ended" }),
    ]);
    const [one, two] = await Promise.all([person("list-1"), person("list-2")]);
    for (const [who, code] of [
      [one, shared.code],
      [two, shared.code],
      [one, batch.codes[0]],
      [two, batch.codes[1]],
      [one, full.code],
    ] as const) {
      expect(await reasonOf(redeemGift(who.id, code))).toBe("ok");
    }
    await db
      .update(gift)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(gift.id, late.id));
    await actions.endGift({ id: ended.id });
    const { rows, total } = await listGifts(admin, {
      q: "listed",
      page: 1,
      pageSize: 25,
    });
    expect(total).toBe(5);
    const seen = Object.fromEntries(
      rows.map((row) => [
        row.name,
        [row.used, row.total, row.status, row.hint],
      ]),
    );
    expect(seen).toEqual({
      "Listed shared": [2, 100, "active", shared.code.slice(-4)],
      "Listed batch": [2, 4, "active", null],
      "Listed full": [1, 1, "usedUp", full.code.slice(-4)],
      "Listed late": [0, 100, "expired", late.code.slice(-4)],
      "Listed ended": [0, 100, "ended", ended.code.slice(-4)],
    });
  });

  it("finds a gift by a whole code, and who used it", async () => {
    const { id, codes } = await make({ kind: "single", people: 2 });
    const who = await person("found");
    await redeemGift(who.id, codes[0]);
    const search = (q: string) =>
      listGifts(admin, { q, page: 1, pageSize: 25 });
    const used = await search(codes[0] ?? "");
    expect(used.rows.map((row) => row.id)).toEqual([id]);
    expect(used.match).toMatchObject({
      used: true,
      redeemedBy: { email: who.email },
    });
    expect((await search(codes[1] ?? "")).match).toMatchObject({
      used: false,
      redeemedBy: null,
    });
    expect((await search("2222222222222222")).match).toBeNull();
  });

  it.each([
    { credits: 0 },
    { credits: 10_001 },
    { credits: 1.5 },
    { people: 0 },
    { people: 100_001 },
    { kind: "single", people: 501 },
    { credits: 10_000, people: 101 },
    { name: " " },
    { lastDay: "2020-01-01" },
  ])("refuses %j", async (input) => {
    await expect(make(input)).rejects.toThrow();
  });

  it("is a 404 for everyone else, and asks for the password", async () => {
    const input = {
      name: "Mine",
      kind: "shared",
      credits: 1,
      people: 1,
      lastDay: null,
    };
    as(plain);
    expect(await actions.createGift(input)).toMatchObject({ status: 404 });
    as(root);
    await db
      .update(session)
      .set({ reauthenticatedAt: null })
      .where(eq(session.userId, root.id));
    expect(await actions.createGift(input)).toMatchObject({
      code: "reauthenticate",
    });
    await db
      .update(session)
      .set({ reauthenticatedAt: new Date() })
      .where(eq(session.userId, root.id));
  });
});

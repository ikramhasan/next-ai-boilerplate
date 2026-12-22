import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, desc, eq, inArray, isNull, like } from "drizzle-orm";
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
import { announcement, announcementDismissal } from "@/db/schema/announcement";
import { session } from "@/db/schema/auth";
import * as actions from "@/lib/admin/actions";
import { dismissAnnouncementAction } from "@/lib/announcements/actions";
import { getAnnouncementForUser } from "@/lib/announcements/store";
import { confirmPassword } from "@/lib/auth/actions";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * Announcements against the real database and auth: publishing and ending
 * are sudo admin actions (a 404 for everyone else), each with its audit row;
 * at most one is live, even under concurrent publishes; the text is cleaned
 * to one line and the link checked on the server; a user's dismissal hides
 * that announcement only, for that account only.
 */

const run$ = promisify(execFile);
type Account = Awaited<ReturnType<typeof createVerifiedUser>>;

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
          "x-app-peer-ip": "203.0.113.9",
          "user-agent": "announcements-itest",
        })
      : new Headers(),
  );
}

let admin: Account;
let reader: Account;
let other: Account;
/** Every announcement this file published, removed afterwards. */
const published: string[] = [];

const NOT_FOUND = { ok: false, status: 404, error: "Not found." };
const WARNING = {
  messages: { en: "Maintenance tonight", bn: "আজ রাতে রক্ষণাবেক্ষণ" },
  linkUrl: "/settings",
  tone: "warning",
};

async function publish(input: object = WARNING): Promise<string> {
  as(admin);
  const result = await actions.publishAnnouncement(input);
  if (!result.ok) {
    throw new Error(`publish failed: ${JSON.stringify(result)}`);
  }
  published.push(result.data.id);
  return result.data.id;
}

async function liveRows() {
  return db.select().from(announcement).where(isNull(announcement.endedAt));
}

async function eventsOf(action: string) {
  return db
    .select()
    .from(adminEvent)
    .where(
      and(eq(adminEvent.action, action), eq(adminEvent.actorUserId, admin.id)),
    )
    .orderBy(desc(adminEvent.createdAt), desc(adminEvent.id));
}

async function endAnyLive() {
  await db
    .update(announcement)
    .set({ endedAt: new Date() })
    .where(isNull(announcement.endedAt));
}

beforeAll(async () => {
  await clearRateLimits();
  admin = await createVerifiedUser("announce-admin");
  await clearRateLimits();
  await enableTwoFactor(admin);
  reader = await createVerifiedUser("announce-reader");
  await clearRateLimits();
  other = await createVerifiedUser("announce-other");
  await clearRateLimits();
  await run$(process.execPath, ["scripts/admin.mts", "grant", admin.email]);
  as(admin);
  await unlockAdmin(admin.id);
  expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
  await endAnyLive();
});

beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  if (published.length > 0) {
    await db.delete(announcement).where(inArray(announcement.id, published));
  }
  await db
    .delete(adminEvent)
    .where(like(adminEvent.actorLabel, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

describe("everyone but a full admin", () => {
  it("gets the ordinary 404 result from publish and end", async () => {
    for (const who of [null, reader]) {
      as(who);
      expect(await actions.publishAnnouncement(WARNING)).toEqual(NOT_FOUND);
      expect(await actions.endAnnouncement({})).toEqual(NOT_FOUND);
    }
    expect(await liveRows()).toEqual([]);
  });
});

describe("sudo", () => {
  it("is required to publish and to end", async () => {
    await db
      .update(session)
      .set({ reauthenticatedAt: null })
      .where(eq(session.userId, admin.id));
    as(admin);
    expect(await actions.publishAnnouncement(WARNING)).toMatchObject({
      ok: false,
      code: "reauthenticate",
    });
    expect(await actions.endAnnouncement({})).toMatchObject({
      ok: false,
      code: "reauthenticate",
    });
    expect(await liveRows()).toEqual([]);
    expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
  });
});

describe("publishing", () => {
  it("refuses a missing English line and a link that is not https or a path", async () => {
    as(admin);
    for (const input of [
      { ...WARNING, messages: { bn: "শুধু বাংলা" } },
      { ...WARNING, messages: { en: "   " } },
      { ...WARNING, messages: { en: "x".repeat(201) } },
      { ...WARNING, linkUrl: "javascript:alert(1)" },
      { ...WARNING, linkUrl: "//evil.example" },
      { ...WARNING, linkUrl: "http://example.com" },
      { ...WARNING, tone: "danger" },
    ]) {
      expect(
        await actions.publishAnnouncement(input),
        JSON.stringify(input),
      ).toMatchObject({ ok: false, status: 400 });
    }
    expect(await liveRows()).toEqual([]);
  });

  it("stores one line and audits it", async () => {
    const id = await publish({
      ...WARNING,
      messages: { en: "  Down\n\ntonight\u202E at 22:00 ", bn: "" },
    });
    const [row] = await db
      .select()
      .from(announcement)
      .where(eq(announcement.id, id));
    expect(row?.messages).toEqual({ en: "Down tonight at 22:00" });
    expect(row?.publishedBy).toBe(admin.id);
    const [event] = await eventsOf("announcement.publish");
    expect(event?.details).toMatchObject({ announcementId: id });
  });

  it("replaces the live one and shows again to a user who closed the last", async () => {
    const first = await publish();
    as(reader);
    expect(await dismissAnnouncementAction({ id: first })).toEqual({
      ok: true,
      data: null,
    });
    expect(await getAnnouncementForUser(reader.id, "en")).toBeNull();

    const second = await publish({ ...WARNING, tone: "info", linkUrl: "" });
    const live = await liveRows();
    expect(live.map((row) => row.id)).toEqual([second]);
    const [event] = await eventsOf("announcement.publish");
    expect(event?.details).toMatchObject({
      announcementId: second,
      replacedId: first,
    });
    expect(await getAnnouncementForUser(reader.id, "bn")).toEqual({
      id: second,
      text: WARNING.messages.bn,
      linkUrl: null,
      tone: "info",
    });
  });

  it("leaves exactly one live announcement under concurrent publishes", async () => {
    as(admin);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => actions.publishAnnouncement(WARNING)),
    );
    for (const result of results) {
      expect(result.ok).toBe(true);
      if (result.ok) {
        published.push(result.data.id);
      }
    }
    expect(await liveRows()).toHaveLength(1);
  });
});

describe("dismissing", () => {
  it("hides it for that account only", async () => {
    const id = await publish();
    as(reader);
    expect((await dismissAnnouncementAction({ id })).ok).toBe(true);
    // Again: idempotent.
    expect((await dismissAnnouncementAction({ id })).ok).toBe(true);
    expect(await getAnnouncementForUser(reader.id, "en")).toBeNull();
    expect(await getAnnouncementForUser(other.id, "en")).toMatchObject({
      id,
      text: WARNING.messages.en,
    });
    const rows = await db
      .select()
      .from(announcementDismissal)
      .where(eq(announcementDismissal.announcementId, id));
    expect(rows.map((row) => row.userId)).toEqual([reader.id]);
  });

  it("does nothing for an unknown id and refuses a malformed one", async () => {
    as(reader);
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect((await dismissAnnouncementAction({ id: unknown })).ok).toBe(true);
    const rows = await db
      .select()
      .from(announcementDismissal)
      .where(eq(announcementDismissal.announcementId, unknown));
    expect(rows).toEqual([]);
    expect(await dismissAnnouncementAction({ id: "nope" })).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it("needs a signed-in user", async () => {
    as(null);
    const result = await dismissAnnouncementAction({ id: published[0] });
    expect(result.ok).toBe(false);
  });
});

describe("ending", () => {
  it("takes it down for everyone, audited; ending nothing writes nothing", async () => {
    const id = await publish();
    as(admin);
    expect(await actions.endAnnouncement({})).toEqual({
      ok: true,
      data: { ended: true },
    });
    expect(await liveRows()).toEqual([]);
    expect(await getAnnouncementForUser(other.id, "en")).toBeNull();
    const [event] = await eventsOf("announcement.end");
    expect(event?.details).toMatchObject({ announcementId: id });

    const before = (await eventsOf("announcement.end")).length;
    expect(await actions.endAnnouncement({})).toEqual({
      ok: true,
      data: { ended: false },
    });
    expect(await eventsOf("announcement.end")).toHaveLength(before);
  });
});

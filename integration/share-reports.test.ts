import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, desc, eq, isNull, like } from "drizzle-orm";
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
import { user } from "@/db/schema/auth";
import { chat, message } from "@/db/schema/chat";
import { chatShare, shareReport } from "@/db/schema/share";
import * as actions from "@/lib/admin/actions";
import { parseAdminReportFilters } from "@/lib/admin/filters";
import {
  countOpenShareReports,
  listShareReports,
} from "@/lib/admin/share-reports";
import { deleteChat, listChats } from "@/lib/ai/chat/data";
import { confirmPassword } from "@/lib/auth/actions";
import {
  type AdminContext,
  NotAdminError,
  requireAdminApi,
} from "@/lib/auth/session";
import {
  MAX_OPEN_REPORTS_PER_CHAT,
  REPORTS_PER_CLIENT,
} from "@/lib/sharing/limits";
import {
  getChatShare,
  getChatShareSettings,
  inviteToShare,
  listSharedByMe,
  ShareError,
  setSharePublic,
  stopSharing,
  updateShareSnapshot,
} from "@/lib/sharing/owner";
import { reportableShare, storeReport } from "@/lib/sharing/reports";
import { listSharedWithMe, loadSharedChat } from "@/lib/sharing/viewer";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  BASE,
  CAPTCHA,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
  uniqueEmail,
  waitForEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * Reported public links against the real database: who may report and what
 * is kept, an admin's decisions (sudo, audited, in force at once, and not
 * undone by the owner), the app-wide switch, and the owner's own list.
 */

const run$ = promisify(execFile);
const NOT_FOUND = { ok: false, status: 404, error: "Not found." };
const REASON = { reason: "scam", note: null } as const;

type Account = Awaited<ReturnType<typeof createVerifiedUser>>;
type Owner = { id: string; name: string; email: string };

let admin: Account;
let normal: Account;
let owner: Owner;

const viewer = (who: { id: string; email: string }) => ({
  id: who.id,
  email: who.email,
  emailVerified: true,
});

function as(account: Account | null) {
  setRequestHeaders(
    account
      ? account.browser.headers({ "x-app-peer-ip": "203.0.113.12" })
      : new Headers(),
  );
}

async function enableTwoFactor(account: Account): Promise<void> {
  const enable = await authFetch(account.browser, "/two-factor/enable", {
    body: { password: account.password },
  });
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  const verified = await authFetch(account.browser, "/two-factor/verify-totp", {
    body: { code: totp(secret) },
  });
  expect(verified.status).toBe(200);
}

async function seedChat(
  userId: string,
  values: Partial<typeof chat.$inferInsert> = {},
) {
  const chatId = crypto.randomUUID();
  await db.insert(chat).values({
    id: chatId,
    userId,
    title: "Trip planning",
    modelId: "claude-opus-5-6",
    effort: "medium",
    ...values,
  });
  const leafId = await addMessage(chatId, null);
  return { chatId, leafId };
}

async function addMessage(chatId: string, parentId: string | null) {
  const id = crypto.randomUUID();
  await db.insert(message).values({
    id,
    chatId,
    parentId,
    role: "assistant",
    parts: [{ type: "text", text: "Private words" }],
    status: "completed",
  });
  await db.update(chat).set({ selectedLeafId: id }).where(eq(chat.id, chatId));
  return id;
}

/** A chat of `by` shared with anyone; its share id. */
async function publicChat(by: { id: string } = owner) {
  const seeded = await seedChat(by.id);
  const share = await setSharePublic(by.id, seeded.chatId, true);
  return { ...seeded, shareId: share?.shareId ?? "" };
}

async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ShareError) {
      return error.code;
    }
    throw error;
  }
  return "no refusal";
}

/** Dismiss every report the chat has, as if all were on screen. */
async function dismiss(chatId: string) {
  const rows = await reportsOf(chatId);
  return actions.dismissShareReports({
    chatId,
    reportIds:
      rows.length > 0 ? rows.map((row) => row.id) : [crypto.randomUUID()],
  });
}

const reportsOf = (chatId: string) =>
  db.select().from(shareReport).where(eq(shareReport.chatId, chatId));

async function entryOf(
  context: AdminContext,
  chatId: string,
  status: "open" | "removed" | "dismissed" = "open",
) {
  const list = await listShareReports(
    context,
    parseAdminReportFilters({ status, pageSize: "100" }),
  );
  return list.rows.find((row) => row.chatId === chatId) ?? null;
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

async function setPublicLinks(enabled: boolean) {
  await db
    .insert(appSetting)
    .values({ id: true, publicLinksEnabled: enabled })
    .onConflictDoUpdate({
      target: appSetting.id,
      set: { publicLinksEnabled: enabled },
    });
}

beforeAll(async () => {
  await clearRateLimits();
  admin = await createVerifiedUser("reports-admin");
  await clearRateLimits();
  await enableTwoFactor(admin);
  normal = await createVerifiedUser("reports-normal");
  await run$(process.execPath, ["scripts/admin.mts", "grant", admin.email]);
  const [row] = await db
    .insert(user)
    .values({
      name: "Ada Owner",
      email: uniqueEmail("reports-owner"),
      emailVerified: true,
      locale: "en",
    })
    .returning({ id: user.id, name: user.name, email: user.email });
  if (!row) {
    throw new Error("no user");
  }
  owner = row;
  as(admin);
  await unlockAdmin(admin.id);
});

beforeEach(async () => {
  await clearRateLimits();
  as(admin);
});

afterAll(async () => {
  await setPublicLinks(true);
  await db
    .delete(adminEvent)
    .where(like(adminEvent.actorLabel, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

/** What the report route does, without its limits. */
async function reportShare(
  shareId: string,
  viewer: Parameters<typeof reportableShare>[1],
  report: Parameters<typeof storeReport>[1],
): Promise<boolean> {
  const share = await reportableShare(shareId, viewer);
  if (share) {
    await storeReport(share, report);
  }
  return share !== null;
}

describe("reporting", () => {
  it("is for whoever opens a public link, and keeps nothing about them", async () => {
    const { chatId, leafId, shareId } = await publicChat();
    expect(await reportShare(shareId, null, REASON)).toBe(true);
    expect(
      await reportShare(shareId, viewer(normal), {
        reason: "private",
        note: "My address",
      }),
    ).toBe(true);
    const rows = await reportsOf(chatId);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.leafMessageId === leafId)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(normal.id);
    expect(JSON.stringify(rows)).not.toContain(normal.email);
    expect((await loadSharedChat(shareId, null))?.reportable).toBe(true);
    expect((await loadSharedChat(shareId, viewer(owner)))?.reportable).toBe(
      false,
    );
  });

  it("answers the same for a link that is missing, not public or one's own", async () => {
    const { chatId, shareId } = await publicChat();
    expect(await reportShare(shareId, viewer(owner), REASON)).toBe(false);
    expect(await reportShare(crypto.randomUUID(), null, REASON)).toBe(false);
    expect(await reportShare("nonsense", null, REASON)).toBe(false);
    await setSharePublic(owner.id, chatId, false);
    await inviteToShare(owner, chatId, [normal.email]);
    expect(await reportShare(shareId, null, REASON)).toBe(false);
    // Invited, but there is no public link to report.
    expect(await reportShare(shareId, viewer(normal), REASON)).toBe(false);
    expect(await reportsOf(chatId)).toEqual([]);
  });

  it("stops storing once a chat has enough open reports", async () => {
    const { chatId, leafId, shareId } = await publicChat();
    await db.insert(shareReport).values(
      Array.from({ length: MAX_OPEN_REPORTS_PER_CHAT }, () => ({
        chatId,
        leafMessageId: leafId,
        reason: "scam" as const,
      })),
    );
    expect(await reportShare(shareId, null, REASON)).toBe(true);
    expect(await reportsOf(chatId)).toHaveLength(MAX_OPEN_REPORTS_PER_CHAT);
  });

  it("through the route needs our origin, a captcha and patience", async () => {
    as(null);
    const { POST } = await import("@/app/api/share/[shareId]/report/route");
    const { chatId, shareId } = await publicChat();
    const post = (
      id: string,
      body: Record<string, unknown>,
      headers: Record<string, string> = {},
    ) => {
      const text = JSON.stringify({ captcha: CAPTCHA, ...body });
      return POST(
        new Request(`${BASE}/api/share/${id}/report`, {
          method: "POST",
          headers: {
            origin: new URL(BASE).origin,
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(text)),
            "x-app-peer-ip": "203.0.113.50",
            ...headers,
          },
          body: text,
        }),
        { params: Promise.resolve({ shareId: id }) },
      );
    };
    const foreign = await post(shareId, REASON, {
      origin: "https://evil.test",
    });
    expect(foreign.status).toBe(403);
    for (const bad of [
      { reason: "boring" },
      { reason: "scam", captcha: "" },
      { reason: "scam", note: "x".repeat(501) },
      { reason: "scam", note: "a\0b" },
    ]) {
      expect((await post(shareId, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await reportsOf(chatId)).toEqual([]);

    const missing = await post(crypto.randomUUID(), REASON);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_found" });

    const sent = await post(shareId, { reason: "scam", note: "  spam  " });
    expect(sent.status).toBe(200);
    expect(await reportsOf(chatId)).toMatchObject([
      { reason: "scam", note: "spam", resolvedAt: null },
    ]);

    // The missing one and this one counted; the rest of the hour's.
    for (let used = 2; used < REPORTS_PER_CLIENT.max; used++) {
      expect((await post(shareId, REASON)).status).toBe(200);
    }
    const limited = await post(shareId, REASON);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    // No address to tell people apart by: nobody else's few count.
    const unknown = { "x-app-peer-ip": "" };
    for (let sent = 0; sent <= REPORTS_PER_CLIENT.max; sent++) {
      expect((await post(shareId, REASON, unknown)).status).toBe(200);
    }
    // Counted under a hash: the table never holds the address with it.
    const counters = await db.execute<{ key: string }>(
      "select key from rate_limit where key like 'app:share-report:%'",
    );
    expect(counters.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(counters.rows)).not.toContain("203.0.113.50");
  });
});

describe("the admin's side", () => {
  it("is nobody else's, and every decision needs the password", async () => {
    const { chatId, shareId } = await publicChat();
    await reportShare(shareId, null, REASON);
    const decisions = [
      actions.takeDownShare,
      ({ chatId: id }: { chatId: string }) => dismiss(id),
      actions.restoreShare,
    ];
    for (const account of [null, normal]) {
      as(account);
      for (const decide of decisions) {
        expect(await decide({ chatId })).toEqual(NOT_FOUND);
      }
      expect(await actions.setPublicLinksEnabled({ enabled: false })).toEqual(
        NOT_FOUND,
      );
    }
    const forged = { user: { id: admin.id } } as unknown as AdminContext;
    await expect(
      listShareReports(forged, parseAdminReportFilters({})),
    ).rejects.toThrow(NotAdminError);
    await expect(countOpenShareReports(forged)).rejects.toThrow(NotAdminError);

    as(admin);
    for (const decide of decisions) {
      expect(await decide({ chatId })).toMatchObject({
        ok: false,
        code: "reauthenticate",
      });
    }
    expect((await loadSharedChat(shareId, null))?.access).toBe("public");
    expect((await confirmPassword({ password: admin.password })).ok).toBe(true);
  });

  it("lists a reported chat once, without anything of the conversation", async () => {
    const { chatId, leafId, shareId } = await publicChat();
    const context = await requireAdminApi();
    const before = await countOpenShareReports(context);
    await reportShare(shareId, null, { reason: "sexual", note: "Look" });
    const newLeaf = await addMessage(chatId, leafId);
    await updateShareSnapshot(owner.id, chatId);
    await reportShare(shareId, null, REASON);
    expect(await countOpenShareReports(context)).toBe(before + 1);

    const entry = await entryOf(context, chatId);
    expect(entry).toMatchObject({
      chatId,
      owner: { id: owner.id, email: owner.email },
      messageId: newLeaf,
      link: "public",
      resolvedAt: null,
      reports: [
        { reason: "scam", note: null },
        { reason: "sexual", note: "Look" },
      ],
    });
    expect(Number.isNaN(Date.parse(entry?.reports[0]?.at ?? ""))).toBe(false);
    expect(JSON.stringify(entry)).not.toMatch(/Trip planning|Private words/);
    await setSharePublic(owner.id, chatId, false);
    expect((await entryOf(context, chatId))?.link).toBe("restricted");
    // Still there after the owner stops sharing; gone with the chat.
    await stopSharing(owner.id, chatId);
    expect((await entryOf(context, chatId))?.link).toBe("none");
    expect(await actions.takeDownShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await reportsOf(chatId)).toHaveLength(2);
    await deleteChat(owner.id, chatId);
    expect(await entryOf(context, chatId)).toBeNull();
  });

  it("cannot touch a link nobody reported", async () => {
    const { chatId, shareId } = await publicChat();
    for (const decide of [
      actions.takeDownShare,
      ({ chatId: id }: { chatId: string }) => dismiss(id),
      actions.restoreShare,
    ]) {
      expect(await decide({ chatId })).toMatchObject({
        ok: false,
        status: 404,
      });
    }
    expect((await loadSharedChat(shareId, null))?.access).toBe("public");
  });
});

describe("a takedown", () => {
  it("closes the link for everyone, and the owner cannot undo it", async () => {
    const { chatId, shareId } = await publicChat();
    await inviteToShare(owner, chatId, [normal.email]);
    await reportShare(shareId, null, REASON);
    const after = Date.now();
    expect(await actions.takeDownShare({ chatId })).toEqual({
      ok: true,
      data: { removed: true },
    });

    for (const who of [null, viewer(normal), viewer(owner)]) {
      expect(await loadSharedChat(shareId, who)).toBeNull();
    }
    expect(await reportShare(shareId, null, REASON)).toBe(false);
    const image = await (
      await import("@/app/api/share/[shareId]/attachments/[attachmentId]/route")
    ).GET(new Request(`${BASE}/api/share/${shareId}/attachments/x`), {
      params: Promise.resolve({
        shareId,
        attachmentId: crypto.randomUUID(),
      }),
    });
    expect(image.status).toBe(404);
    expect(
      (await listSharedWithMe(viewer(normal))).some(
        (item) => item.shareId === shareId,
      ),
    ).toBe(false);

    // Every way of sharing it again.
    expect(await refusal(setSharePublic(owner.id, chatId, true))).toBe(
      "removed",
    );
    expect(
      await refusal(inviteToShare(owner, chatId, [uniqueEmail("later")])),
    ).toBe("removed");
    expect(await refusal(updateShareSnapshot(owner.id, chatId))).toBe(
      "removed",
    );
    expect(await refusal(stopSharing(owner.id, chatId))).toBe("removed");
    const branch = await seedChat(owner.id, { branchedFromChatId: chatId });
    expect(await refusal(setSharePublic(owner.id, branch.chatId, true))).toBe(
      "removed",
    );
    expect(await getChatShare(owner.id, branch.chatId)).toEqual({
      share: null,
    });

    // The owner sees it, in the dialog, in the list and in the sidebar.
    expect((await getChatShare(owner.id, chatId))?.share?.removed).toBe(true);
    const mine = await listSharedByMe(owner.id, 100);
    expect(mine.items.find((item) => item.chatId === chatId)?.removed).toBe(
      true,
    );
    const { items } = await listChats(owner.id, { limit: 100 });
    expect(items.find((item) => item.id === chatId)?.sharing).toBeNull();

    const mail = await waitForEmail(owner.email, /link you shared/i, { after });
    expect(mail.text).toContain("“Trip planning”");
    expect(mail.text).not.toMatch(/report/i);

    const event = await lastEvent("share.take_down");
    expect(event).toMatchObject({
      targetUserId: owner.id,
      targetEmail: owner.email,
      details: { chatId, shareIds: [shareId], wasPublic: true, reports: 1 },
    });
    expect(JSON.stringify(event)).not.toContain("Trip planning");
    const context = await requireAdminApi();
    expect(await entryOf(context, chatId)).toBeNull();
    expect(await entryOf(context, chatId, "removed")).toMatchObject({
      link: "removed",
      reports: [{ reason: "scam" }],
    });
  });

  it("can be undone by an admin: the same link opens again", async () => {
    const { chatId, shareId } = await publicChat();
    await reportShare(shareId, null, REASON);
    await actions.takeDownShare({ chatId });
    expect(await actions.restoreShare({ chatId })).toEqual({
      ok: true,
      data: { restored: true },
    });
    expect((await loadSharedChat(shareId, null))?.access).toBe("public");
    expect(await lastEvent("share.restore")).toMatchObject({
      details: { chatId, shareIds: [shareId] },
    });
    expect(await actions.restoreShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await stopSharing(owner.id, chatId)).toBe(true);
  });

  it("takes the links of its branches along, and brings back only those", async () => {
    const source = await publicChat();
    const branchOf = async (chatId: string) => {
      const { chatId: id } = await seedChat(owner.id, {
        branchedFromChatId: chatId,
      });
      const share = await setSharePublic(owner.id, id, true);
      return { chatId: id, shareId: share?.shareId ?? "" };
    };
    const branch = await branchOf(source.chatId);
    const deeper = await branchOf(branch.chatId);
    const earlier = await branchOf(source.chatId);
    const other = await publicChat();
    for (const { shareId } of [source, earlier]) {
      await reportShare(shareId, null, REASON);
    }
    await actions.takeDownShare({ chatId: earlier.chatId });
    await actions.takeDownShare({ chatId: source.chatId });
    for (const { shareId } of [source, branch, deeper, earlier]) {
      expect(await loadSharedChat(shareId, null)).toBeNull();
    }
    expect(await loadSharedChat(other.shareId, null)).not.toBeNull();
    // The chat in between goes: what hung on it still comes back.
    await deleteChat(owner.id, branch.chatId);
    await actions.restoreShare({ chatId: source.chatId });
    for (const { shareId } of [source, deeper]) {
      expect(await loadSharedChat(shareId, null)).not.toBeNull();
    }
    // Taken down for itself, before: it stays down.
    expect(await loadSharedChat(earlier.shareId, null)).toBeNull();
  });

  it("of a branch that is already down is its own, and outlives its source's restore", async () => {
    const source = await publicChat();
    const { chatId } = await seedChat(owner.id, {
      branchedFromChatId: source.chatId,
    });
    const shareId =
      (await setSharePublic(owner.id, chatId, true))?.shareId ?? "";
    await reportShare(source.shareId, null, REASON);
    await reportShare(shareId, null, REASON);
    await actions.takeDownShare({ chatId: source.chatId });
    const context = await requireAdminApi();
    expect((await entryOf(context, chatId))?.link).toBe("removed");
    // Down with its source, but not for itself: nothing to restore yet.
    expect(await actions.restoreShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await actions.takeDownShare({ chatId })).toMatchObject({ ok: true });
    expect(await actions.takeDownShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    await actions.restoreShare({ chatId: source.chatId });
    expect(await loadSharedChat(source.shareId, null)).not.toBeNull();
    expect(await loadSharedChat(shareId, null)).toBeNull();
    expect((await entryOf(context, chatId, "removed"))?.restorable).toBe(true);

    // Restored, then down with its source: its old report does not bring
    // the source back.
    await actions.restoreShare({ chatId });
    await reportShare(source.shareId, null, REASON);
    await actions.takeDownShare({ chatId: source.chatId });
    expect(await entryOf(context, chatId, "removed")).toMatchObject({
      link: "removed",
      restorable: false,
    });
    expect(await actions.restoreShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await loadSharedChat(source.shareId, null)).toBeNull();
  });

  it("needs an open report: a page somebody else already settled is refused", async () => {
    const { chatId, shareId } = await publicChat();
    await reportShare(shareId, null, REASON);
    await dismiss(chatId);
    expect(await actions.takeDownShare({ chatId })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await loadSharedChat(shareId, null)).not.toBeNull();
  });

  it("never leaves a removed chat shareable when the owner stops it at the same moment", async () => {
    const { chatId, shareId } = await publicChat();
    await reportShare(shareId, null, REASON);
    const [taken] = await Promise.all([
      actions.takeDownShare({ chatId }),
      stopSharing(owner.id, chatId).catch(() => false),
    ]);
    const state = await getChatShare(owner.id, chatId);
    // Whoever was first: taken down and still there, or gone and reported.
    expect(state?.share?.removed ?? false).toBe(taken.ok);
    expect(await loadSharedChat(shareId, null)).toBeNull();
  });

  it("is refused for an admin's own link and another admin's", async () => {
    const mine = await publicChat(admin);
    await reportShare(mine.shareId, null, REASON);
    for (const decide of [
      actions.takeDownShare,
      ({ chatId: id }: { chatId: string }) => dismiss(id),
    ]) {
      expect(await decide({ chatId: mine.chatId })).toMatchObject({
        ok: false,
        status: 400,
      });
    }
    // Once they stopped sharing it there is nothing left to judge.
    await stopSharing(admin.id, mine.chatId);
    expect(await dismiss(mine.chatId)).toMatchObject({ ok: true });

    const theirs = await publicChat(normal);
    await reportShare(theirs.shareId, null, REASON);
    await run$(process.execPath, ["scripts/admin.mts", "grant", normal.email]);
    try {
      expect(
        await actions.takeDownShare({ chatId: theirs.chatId }),
      ).toMatchObject({ ok: false, status: 403 });
      expect(await dismiss(theirs.chatId)).toMatchObject({ ok: true });
    } finally {
      await run$(process.execPath, [
        "scripts/admin.mts",
        "revoke",
        normal.email,
      ]);
    }
  });
});

describe("dismissing", () => {
  it("closes the open reports, leaves the link, and a new report opens it again", async () => {
    const { chatId, shareId } = await publicChat();
    await reportShare(shareId, null, REASON);
    await reportShare(shareId, null, REASON);
    expect(await dismiss(chatId)).toEqual({
      ok: true,
      data: { dismissed: 2 },
    });
    expect((await loadSharedChat(shareId, null))?.access).toBe("public");
    expect(await lastEvent("share.dismiss_reports")).toMatchObject({
      targetUserId: owner.id,
      details: { chatId, reports: 2 },
    });
    expect(await dismiss(chatId)).toMatchObject({
      ok: false,
      status: 404,
    });
    // One arrives after the admin's page was drawn: it stays open.
    await reportShare(shareId, null, REASON);
    const context = await requireAdminApi();
    const seen = (await entryOf(context, chatId))?.reports ?? [];
    await reportShare(shareId, null, { reason: "private", note: "New" });
    expect(
      await actions.dismissShareReports({
        chatId,
        reportIds: seen.map((report) => report.id),
      }),
    ).toEqual({ ok: true, data: { dismissed: 1 } });
    expect((await entryOf(context, chatId))?.reports).toMatchObject([
      { reason: "private", note: "New" },
    ]);
    expect(
      await db
        .select()
        .from(shareReport)
        .where(
          and(eq(shareReport.chatId, chatId), isNull(shareReport.resolvedAt)),
        ),
    ).toHaveLength(1);
  });
});

describe("public links switched off", () => {
  it("open for invited people only, and come back as they were", async () => {
    const { chatId, shareId } = await publicChat();
    await inviteToShare(owner, chatId, [normal.email]);
    expect(await actions.setPublicLinksEnabled({ enabled: false })).toEqual({
      ok: true,
      data: { enabled: false },
    });
    try {
      expect(await lastEvent("settings.public_links_enabled")).toMatchObject({
        details: { previous: true, enabled: false },
      });
      expect(await loadSharedChat(shareId, null)).toBeNull();
      const stranger = { id: admin.id, email: admin.email };
      expect(await loadSharedChat(shareId, viewer(stranger))).toBeNull();
      expect(await loadSharedChat(shareId, viewer(normal))).toMatchObject({
        access: "invited",
        reportable: false,
      });
      expect((await loadSharedChat(shareId, viewer(owner)))?.access).toBe(
        "owner",
      );
      expect(await reportShare(shareId, null, REASON)).toBe(false);

      // The owner keeps the setting, and cannot make another chat public.
      expect(await getChatShareSettings(owner.id, chatId)).toMatchObject({
        publicLinks: false,
        share: { isPublic: true },
      });
      const other = await seedChat(owner.id);
      expect(await refusal(setSharePublic(owner.id, other.chatId, true))).toBe(
        "public-off",
      );
      expect(
        await db
          .select()
          .from(chatShare)
          .where(eq(chatShare.chatId, other.chatId)),
      ).toEqual([]);
      const invited = await inviteToShare(owner, other.chatId, [normal.email]);
      expect(invited.share.isPublic).toBe(false);
      const second = await publicChatWhileOff();
      expect(second).toBe("made invited-only");
    } finally {
      await actions.setPublicLinksEnabled({ enabled: true });
    }
    expect((await loadSharedChat(shareId, null))?.access).toBe("public");
  });

  /** Turning a public chat back to invited people is never refused. */
  async function publicChatWhileOff() {
    const { chatId } = await seedChat(owner.id);
    const leaf = await addMessage(chatId, null);
    await db.insert(chatShare).values({
      chatId,
      userId: owner.id,
      leafMessageId: leaf,
      isPublic: true,
    });
    const share = await setSharePublic(owner.id, chatId, false);
    return share?.isPublic === false ? "made invited-only" : "still public";
  }
});

describe("“Shared by me”", () => {
  it("is every link of the user, newest first, and nobody else's", async () => {
    const [row] = await db
      .insert(user)
      .values({
        name: "Lister",
        email: uniqueEmail("reports-lister"),
        emailVerified: true,
      })
      .returning({ id: user.id, name: user.name, email: user.email });
    if (!row) {
      throw new Error("no user");
    }
    const first = await publicChat(row);
    const second = await seedChat(row.id, { title: null });
    await inviteToShare(row, second.chatId, [
      normal.email,
      uniqueEmail("reports-friend"),
    ]);
    await seedChat(row.id);
    await loadSharedChat(first.shareId, null);

    const { items, more } = await listSharedByMe(row.id, 10);
    expect(more).toBe(false);
    expect(items).toMatchObject([
      { chatId: second.chatId, title: null, isPublic: false, people: 2 },
      { chatId: first.chatId, isPublic: true, people: 0, removed: false },
    ]);
    expect(items[1]?.url).toMatch(new RegExp(`/share/${first.shareId}$`));
    // No read receipts, in any shape.
    expect(JSON.stringify(items)).not.toMatch(/view|open/i);
    expect(await listSharedByMe(row.id, 1)).toMatchObject({
      items: [{ chatId: second.chatId }],
      more: true,
    });
  });
});

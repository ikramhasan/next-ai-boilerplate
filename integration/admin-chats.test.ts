import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { and, eq, like, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { adminEvent } from "@/db/schema/admin";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import {
  ADMIN_CHAT_AUDIT_WINDOW_MS,
  getAdminChat,
  getAdminChatAttachment,
  getAdminChatRuns,
  getAdminToolPayload,
  listAdminUserChats,
} from "@/lib/admin/chats";
import { listAdminEvents } from "@/lib/admin/events";
import { parseAdminEventFilters } from "@/lib/admin/filters";
import {
  type AdminContext,
  NotAdminError,
  requireAdminApi,
} from "@/lib/auth/session";
import { unlockAdmin } from "./admin-unlock";
import {
  authFetch,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
  totp,
  uniqueEmail,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

// Sign-ups wait for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

/*
 * Admins reading users' chats (`src/lib/admin/chats.ts`) against the real
 * database: only a full admin's context gets anything; a chat is found only
 * under its own user; every read writes its `chat.list` / `chat.view` audit
 * row first, once per window; reading changes nothing the owner would
 * notice; and `?message=` picks the branch through that message.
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

function as(browser: Browser | null) {
  setRequestHeaders(
    browser
      ? browser.headers({
          "x-app-peer-ip": "203.0.113.9",
          "user-agent": "admin-chats-itest",
        })
      : new Headers(),
  );
}

async function createOwner(label: string) {
  const [row] = await db
    .insert(user)
    .values({
      name: `Owner ${label}`,
      email: uniqueEmail(label),
      emailVerified: true,
    })
    .returning();
  if (!row) {
    throw new Error("no user");
  }
  return row;
}

const id = () => crypto.randomUUID();
const at = (minutes: number) => new Date(Date.now() - (60 - minutes) * 60_000);

let adminAccount: Account;
let admin: AdminContext;
let owner: Awaited<ReturnType<typeof createOwner>>;
let stranger: Awaited<ReturnType<typeof createOwner>>;

/**
 * The owner's chat: u1 -> a1 -> u2 -> (a2, a3 regenerated); a1 also has a
 * sibling a1b (an older version) with its own child u3. Selected: a3.
 */
const tree = {
  chatId: id(),
  u1: id(),
  a1: id(),
  a1b: id(),
  u3: id(),
  u2: id(),
  a2: id(),
  a3: id(),
  run: `wrun_test_${id()}`,
  file: id(),
};
const otherChat = id();
const strangerChat = id();
const LAST_READ = at(50);

async function seed() {
  owner = await createOwner("chats-owner");
  stranger = await createOwner("chats-stranger");
  await db.insert(chat).values([
    {
      id: tree.chatId,
      userId: owner.id,
      title: "Secret trip plans",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(40),
      lastReadAt: LAST_READ,
    },
    {
      id: otherChat,
      userId: owner.id,
      title: null,
      modelId: "claude-haiku-5-5",
      effort: "low",
      lastMessageAt: at(10),
      archivedAt: at(11),
      activeRunId: "wrun_running_itest",
    },
    {
      id: strangerChat,
      userId: stranger.id,
      title: "Not the owner's",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(5),
    },
  ]);
  const text = (value: string) => [{ type: "text", text: value }];
  const rows: Omit<typeof message.$inferInsert, "chatId" | "status">[] = [
    {
      id: tree.u1,
      parentId: null,
      role: "user",
      parts: text("Plan a trip"),
      createdAt: at(20),
    },
    {
      id: tree.a1,
      parentId: tree.u1,
      role: "assistant",
      parts: text("Answer one"),
      createdAt: at(21),
    },
    {
      id: tree.a1b,
      parentId: tree.u1,
      role: "assistant",
      parts: text("Answer one, again"),
      createdAt: at(22),
    },
    {
      id: tree.u3,
      parentId: tree.a1b,
      role: "user",
      parts: text("Follow-up on again"),
      createdAt: at(23),
    },
    {
      id: tree.u2,
      parentId: tree.a1,
      role: "user",
      parts: text("And the budget?"),
      createdAt: at(30),
    },
    {
      id: tree.a2,
      parentId: tree.u2,
      role: "assistant",
      parts: text("Budget answer"),
      createdAt: at(31),
      runId: tree.run,
    },
    {
      id: tree.a3,
      parentId: tree.u2,
      role: "assistant",
      parts: text("Budget answer, regenerated"),
      createdAt: at(32),
    },
  ];
  await db.insert(message).values(
    rows.map((row) => ({
      ...row,
      chatId: tree.chatId,
      status: "completed" as const,
    })),
  );
  await db
    .update(chat)
    .set({ selectedLeafId: tree.a3 })
    .where(eq(chat.id, tree.chatId));
  await db.insert(run).values({
    id: tree.run,
    chatId: tree.chatId,
    userId: owner.id,
    assistantMessageId: tree.a2,
    userMessageId: tree.u2,
    trigger: "submit",
    requestedModelId: "claude-opus-5-6",
    effort: "medium",
    status: "completed",
    startedAt: at(30),
    finishedAt: at(31),
  });
  await db.insert(toolCall).values({
    runId: tree.run,
    messageId: tree.a2,
    userId: owner.id,
    toolCallId: `call_${id()}`,
    toolName: "getCurrentTime",
    status: "succeeded",
    attempts: 1,
    input: { secret: "tool input" },
    output: { secret: "tool output" },
  });
  await db.insert(attachment).values({
    id: tree.file,
    userId: owner.id,
    storageKey: `itest/${id()}`,
    filename: "notes.txt",
    mediaType: "text/plain",
    byteSize: 5,
    contentHash: "0".repeat(64),
    status: "ready",
    chatId: tree.chatId,
    messageId: tree.u1,
  });
}

beforeAll(async () => {
  await clearRateLimits();
  adminAccount = await createVerifiedUser("chats-admin");
  await clearRateLimits();
  await enableTwoFactor(adminAccount);
  await run$(process.execPath, [
    "scripts/admin.mts",
    "grant",
    adminAccount.email,
  ]);
  as(adminAccount.browser);
  await unlockAdmin(adminAccount.id);
  admin = await requireAdminApi();
  await seed();
});

afterAll(async () => {
  await db
    .delete(adminEvent)
    .where(like(adminEvent.targetEmail, "%@itest.example.com"));
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

async function events(action: string, targetUserId: string) {
  return db
    .select()
    .from(adminEvent)
    .where(
      and(
        eq(adminEvent.actorUserId, admin.user.id),
        eq(adminEvent.action, action),
        eq(adminEvent.targetUserId, targetUserId),
      ),
    );
}

describe("who may read", () => {
  it("refuses a context that is not an admin's, before reading anything", async () => {
    const forged = { user: admin.user, session: admin.session } as AdminContext;
    const target = { userId: owner.id, chatId: tree.chatId };
    await expect(
      listAdminUserChats(forged, owner.id, { page: 1 }),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(
      getAdminChat(forged, owner.id, tree.chatId, {}),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(
      getAdminChatAttachment(forged, { ...target, attachmentId: tree.file }),
    ).rejects.toBeInstanceOf(NotAdminError);
    await expect(getAdminChatRuns(forged, target, "en")).rejects.toBeInstanceOf(
      NotAdminError,
    );
    await expect(
      getAdminToolPayload(forged, { ...target, callId: id() }),
    ).rejects.toBeInstanceOf(NotAdminError);
    expect(await events("chat.view", owner.id)).toEqual([]);
    expect(await events("chat.list", owner.id)).toEqual([]);
  });

  it("answers null (the ordinary not-found) for the wrong user, malformed or missing ids, and records nothing", async () => {
    as(adminAccount.browser);
    expect(await getAdminChat(admin, stranger.id, tree.chatId, {})).toBeNull();
    expect(await getAdminChat(admin, owner.id, strangerChat, {})).toBeNull();
    expect(await getAdminChat(admin, owner.id, "not-a-uuid", {})).toBeNull();
    expect(await getAdminChat(admin, "x", tree.chatId, {})).toBeNull();
    expect(await getAdminChat(admin, owner.id, id(), {})).toBeNull();
    expect(await listAdminUserChats(admin, id(), { page: 1 })).toBeNull();
    expect(
      await listAdminUserChats(admin, "1; drop table chat", { page: 1 }),
    ).toBeNull();
    // An attachment of another chat, or under another user, is not served.
    expect(
      await getAdminChatAttachment(admin, {
        userId: owner.id,
        chatId: otherChat,
        attachmentId: tree.file,
      }),
    ).toBeNull();
    expect(
      await getAdminChatAttachment(admin, {
        userId: stranger.id,
        chatId: tree.chatId,
        attachmentId: tree.file,
      }),
    ).toBeNull();
    expect(
      await getAdminChatRuns(
        admin,
        { userId: stranger.id, chatId: tree.chatId },
        "en",
      ),
    ).toBeNull();
    const [call] = await db
      .select({ id: toolCall.id })
      .from(toolCall)
      .where(eq(toolCall.runId, tree.run));
    for (const target of [
      { userId: stranger.id, chatId: tree.chatId },
      { userId: stranger.id, chatId: strangerChat },
    ]) {
      expect(
        await getAdminToolPayload(admin, { ...target, callId: call?.id ?? "" }),
      ).toBeNull();
    }
    expect(await events("chat.view", owner.id)).toEqual([]);
    expect(await events("chat.view", stranger.id)).toEqual([]);
  });
});

describe("the list", () => {
  it("shows the user's chats, newest activity first, and records chat.list once per window", async () => {
    as(adminAccount.browser);
    const list = await listAdminUserChats(admin, owner.id.toUpperCase(), {
      page: 1,
    });
    expect(list?.owner).toMatchObject({ id: owner.id, email: owner.email });
    expect(list?.total).toBe(2);
    expect(list?.rows.map((row) => row.id)).toEqual([tree.chatId, otherChat]);
    expect(list?.rows[1]).toMatchObject({
      title: null,
      archived: true,
      running: true,
      messageCount: 0,
    });
    expect(list?.rows[0]).toMatchObject({
      title: "Secret trip plans",
      messageCount: 7,
    });
    await listAdminUserChats(admin, owner.id, { page: 2 });
    const rows = await events("chat.list", owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorLabel: adminAccount.email,
      targetEmail: owner.email,
      details: null,
      ip: "203.0.113.9",
      userAgent: "admin-chats-itest",
    });
  });
});

describe("one chat", () => {
  it("shows the owner's selected branch, with usage, and changes nothing", async () => {
    as(adminAccount.browser);
    const before = await db.select().from(chat).where(eq(chat.id, tree.chatId));
    const view = await getAdminChat(admin, owner.id, tree.chatId, {});
    expect(view?.messages.map((entry) => entry.id)).toEqual([
      tree.u1,
      tree.a1,
      tree.u2,
      tree.a3,
    ]);
    expect(view?.branches[tree.a3]).toEqual({
      index: 1,
      count: 2,
      siblingIds: [tree.a2, tree.a3],
    });
    expect(view?.branches[tree.a1]).toEqual({
      index: 0,
      count: 2,
      siblingIds: [tree.a1, tree.a1b],
    });
    expect(view?.focusMessageId).toBeNull();
    expect(view?.chat).toMatchObject({
      title: "Secret trip plans",
      archived: false,
      running: false,
    });
    // Through another version: the branch through a2, and focus on it.
    const through = await getAdminChat(admin, owner.id, tree.chatId, {
      message: tree.a2,
    });
    expect(through?.messages.map((entry) => entry.id)).toEqual([
      tree.u1,
      tree.a1,
      tree.u2,
      tree.a2,
    ]);
    expect(through?.focusMessageId).toBe(tree.a2);
    // Through an older version high up: its newest descendants below it.
    const older = await getAdminChat(admin, owner.id, tree.chatId, {
      message: tree.a1b,
    });
    expect(older?.messages.map((entry) => entry.id)).toEqual([
      tree.u1,
      tree.a1b,
      tree.u3,
    ]);
    // A message that is not in this chat: the selected branch, no focus.
    const elsewhere = await getAdminChat(admin, owner.id, tree.chatId, {
      message: id(),
    });
    expect(elsewhere?.messages.at(-1)?.id).toBe(tree.a3);
    expect(elsewhere?.focusMessageId).toBeNull();
    // The owner's chat is exactly as it was: selected branch, unread state.
    const after = await db.select().from(chat).where(eq(chat.id, tree.chatId));
    expect(after).toEqual(before);
    expect(after[0]?.selectedLeafId).toBe(tree.a3);
    expect(after[0]?.lastReadAt?.getTime()).toBe(LAST_READ.getTime());
  });

  it("returns the owner's ratings and notes of the chat, every version", async () => {
    as(adminAccount.browser);
    // The chat was viewed just before (same window): no new audit row, so
    // the next test still sees one.
    await db.insert(messageFeedback).values([
      {
        messageId: tree.a1b,
        chatId: tree.chatId,
        userId: owner.id,
        rating: "down",
        comment: "Off topic",
      },
      {
        messageId: tree.a3,
        chatId: tree.chatId,
        userId: owner.id,
        rating: "up",
      },
    ]);
    try {
      const view = await getAdminChat(admin, owner.id, tree.chatId, {});
      // a1b is on another version than the one shown: still returned.
      expect(view?.feedback).toEqual({
        [tree.a1b]: { rating: "down", comment: "Off topic" },
        [tree.a3]: { rating: "up", comment: null },
      });
    } finally {
      await db
        .delete(messageFeedback)
        .where(eq(messageFeedback.chatId, tree.chatId));
    }
  });

  it("records chat.view once per chat and window, then again after it", async () => {
    as(adminAccount.browser);
    let rows = await events("chat.view", owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.details).toEqual({ chatId: tree.chatId });
    // Attachments and run details are the same view.
    const file = await getAdminChatAttachment(admin, {
      userId: owner.id,
      chatId: tree.chatId,
      attachmentId: tree.file,
    });
    expect(file?.filename).toBe("notes.txt");
    const target = { userId: owner.id, chatId: tree.chatId };
    const details = await getAdminChatRuns(admin, target, "en");
    expect(details?.turns.map((turn) => turn.prompt)).toEqual([
      "And the budget?",
    ]);
    const call = details?.turns[0]?.steps.find((step) => step.type === "tool");
    expect(call).toMatchObject({ payload: "lazy" });
    expect(call).not.toHaveProperty("input");
    expect(
      await getAdminToolPayload(admin, { ...target, callId: call?.id ?? "" }),
    ).toHaveProperty("input");
    // The call is in this chat, not in the user's other one.
    expect(
      await getAdminToolPayload(admin, {
        userId: owner.id,
        chatId: otherChat,
        callId: call?.id ?? "",
      }),
    ).toBeNull();
    await db
      .delete(adminEvent)
      .where(sql`${adminEvent.details} ->> 'chatId' = ${otherChat}`);
    // Parallel reads (a chat's thumbnails) add no second row.
    await Promise.all(
      Array.from({ length: 5 }, () =>
        getAdminChat(admin, owner.id, tree.chatId, {}),
      ),
    );
    rows = await events("chat.view", owner.id);
    expect(rows).toHaveLength(1);
    // Another chat of the same user is its own row.
    await getAdminChat(admin, owner.id, otherChat, {});
    expect(await events("chat.view", owner.id)).toHaveLength(2);
    // Past the window, the same chat is recorded again (the old row stays).
    await db
      .update(adminEvent)
      .set({
        createdAt: sql`now() - make_interval(secs => ${ADMIN_CHAT_AUDIT_WINDOW_MS / 1000 + 60})`,
      })
      .where(eq(adminEvent.id, rows[0]?.id ?? ""));
    await getAdminChat(admin, owner.id, tree.chatId, {});
    const after = (await events("chat.view", owner.id)).filter(
      (row) => row.details?.chatId === tree.chatId,
    );
    expect(after).toHaveLength(2);
  });

  it("returns nothing when the audit row cannot be written", async () => {
    as(adminAccount.browser);
    // A fresh chat (no row inside the window) and a failing insert.
    const fresh = id();
    await db.insert(chat).values({
      id: fresh,
      userId: owner.id,
      title: "Fresh",
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    const spy = vi
      .spyOn(db, "transaction")
      .mockRejectedValueOnce(new Error("insert failed"));
    await expect(getAdminChat(admin, owner.id, fresh, {})).rejects.toThrow(
      "insert failed",
    );
    spy.mockRestore();
    expect(
      (await events("chat.view", owner.id)).filter(
        (row) => row.details?.chatId === fresh,
      ),
    ).toEqual([]);
  });

  it("links the audit entry to the chat while it exists", async () => {
    as(adminAccount.browser);
    const log = await listAdminEvents(
      admin,
      parseAdminEventFilters({ target: owner.id, action: "chat.view" }),
    );
    expect(log.rows.length).toBeGreaterThan(0);
    for (const row of log.rows) {
      expect(row.liveChatId).toBe(row.details?.chatId);
    }
    // No conversation content in the log.
    expect(JSON.stringify(log)).not.toMatch(
      /Secret trip|Budget answer|tool input/,
    );
    await db.delete(chat).where(eq(chat.id, otherChat));
    const later = await listAdminEvents(
      admin,
      parseAdminEventFilters({ target: owner.id, action: "chat.view" }),
    );
    expect(
      later.rows.find((row) => row.details?.chatId === otherChat)?.liveChatId,
    ).toBeNull();
  });
});

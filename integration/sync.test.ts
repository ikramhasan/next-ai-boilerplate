import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run } from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import { chatShare } from "@/db/schema/share";
import { syncCursor, syncState } from "@/db/schema/sync";
import { deleteChat, renameChat, selectBranch } from "@/lib/ai/chat/data";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import { CHAT_EDIT_RATE_LIMIT } from "@/lib/ai/limits";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import type { SessionUser } from "@/lib/auth/session";
import type { PullResponse, SyncChat } from "@/lib/sync/protocol";
import { pullChanges } from "@/lib/sync/server/feed";
import { SYNC_TOMBSTONE_RETENTION_MS } from "@/lib/sync/server/limits";
import { closeSyncListener, subscribe } from "@/lib/sync/server/listener";
import { applyMutations } from "@/lib/sync/server/mutations";
import { pruneSyncTombstones } from "@/lib/sync/server/prune";
import { BASE, deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

// No workflow runs here: a started turn streams nothing and ends at once.
vi.mock("workflow/api", () => {
  const empty = () =>
    new ReadableStream({
      start(controller) {
        controller.close();
      },
    });
  return {
    start: async () => ({
      runId: `wrun_test_${crypto.randomUUID()}`,
      getReadable: empty,
    }),
    getRun: () => ({
      status: Promise.resolve("completed"),
      getReadable: empty,
    }),
    resumeHook: async () => undefined,
    deleteRuns: async () => undefined,
  };
});

/*
 * The local replica's change feed against the real database: the deferred
 * triggers of `drizzle/0025_sync-triggers.sql` stamp every change with the
 * owner's next version in commit order, the pull (`pullChanges`) never
 * misses one, and the queued edits (`applyMutations`) act only on the
 * session user's chats.
 */

const id = () => crypto.randomUUID();
const userIds: string[] = [];

async function createUser(label: string): Promise<SessionUser> {
  const [row] = await db
    .insert(user)
    .values({
      name: `Sync ${label}`,
      email: uniqueEmail(`sync-${label}`),
      emailVerified: true,
    })
    .returning();
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: null,
    emailVerified: true,
    twoFactorEnabled: false,
    createdAt: row.createdAt,
    isAdmin: false,
    adminNeedsTwoFactor: false,
  };
}

async function insertChat(userId: string, title = "A chat"): Promise<string> {
  const chatId = id();
  await db
    .insert(chat)
    .values({ id: chatId, userId, title, modelId: "m", effort: "medium" });
  return chatId;
}

async function insertMessage(
  chatId: string,
  values: Partial<typeof message.$inferInsert> = {},
): Promise<string> {
  const messageId = values.id ?? id();
  await db.insert(message).values({
    id: messageId,
    chatId,
    role: "user",
    parts: [{ type: "text", text: "hi" }],
    status: "completed",
    ...values,
  });
  return messageId;
}

async function stateOf(userId: string, chatId: string) {
  const [row] = await db
    .select()
    .from(syncState)
    .where(
      and(
        eq(syncState.userId, userId),
        eq(syncState.entity, "chat"),
        eq(syncState.entityId, chatId),
      ),
    );
  return row;
}

async function cursorOf(userId: string) {
  const [row] = await db
    .select()
    .from(syncCursor)
    .where(eq(syncCursor.userId, userId));
  return row;
}

/** A replica: the chats it holds and its cursor. */
interface Replica {
  cursor: number;
  chats: Map<string, SyncChat>;
}

function applyPull(replica: Replica, response: PullResponse) {
  if (response.reset) {
    replica.chats.clear();
  }
  for (const entry of response.chats) {
    const held = replica.chats.get(entry.id);
    // A chat's version only ever moves forward.
    expect(held === undefined || held.version < entry.version).toBe(true);
    replica.chats.set(entry.id, entry);
  }
  for (const deletedId of response.deleted) {
    replica.chats.delete(deletedId);
  }
  replica.cursor = response.cursor;
}

async function pullUntilDone(
  viewer: SessionUser,
  replica: Replica,
): Promise<void> {
  for (;;) {
    const response = await pullChanges(viewer, replica.cursor);
    applyPull(replica, response);
    if (!response.more) {
      return;
    }
  }
}

function sorted(chats: Map<string, SyncChat>): SyncChat[] {
  return [...chats.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function pgCode(error: unknown): string | undefined {
  let current: unknown = error;
  while (current && typeof current === "object") {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

const pause = (maxMs: number) =>
  sql`select pg_sleep(${(Math.random() * maxMs) / 1000})`;

afterAll(async () => {
  await closeSyncListener();
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("versions in commit order", () => {
  it("a replica pulling while writes race ends up equal to a full pull and to the database", async () => {
    const owner = await createUser("race");
    const pool: string[] = [];
    for (let index = 0; index < 8; index++) {
      pool.push(await insertChat(owner.id, `Seed ${index}`));
    }
    const pick = () => pool[Math.floor(Math.random() * pool.length)] as string;
    const failures: unknown[] = [];

    async function write(step: number) {
      const kind = step % 4;
      try {
        await db.transaction(async (tx) => {
          await tx.execute(pause(10));
          if (kind === 0) {
            const chatId = id();
            await tx.insert(chat).values({
              id: chatId,
              userId: owner.id,
              title: `New ${step}`,
              modelId: "m",
              effort: "medium",
            });
            await tx.execute(pause(10));
            await tx.insert(message).values({
              id: id(),
              chatId,
              role: "user",
              parts: [],
              status: "completed",
            });
            pool.push(chatId);
          } else if (kind === 1) {
            await tx
              .update(chat)
              .set({ title: `Renamed ${step}` })
              .where(eq(chat.id, pick()));
          } else if (kind === 2) {
            const chatId = pick();
            await tx.insert(message).values({
              id: id(),
              chatId,
              role: "user",
              parts: [],
              status: "completed",
            });
            await tx.execute(pause(10));
            await tx
              .update(chat)
              .set({ lastMessageAt: new Date() })
              .where(eq(chat.id, chatId));
          } else {
            await tx.delete(chat).where(eq(chat.id, pick()));
          }
          await tx.execute(pause(10));
        });
      } catch (error) {
        // A message for a chat another transaction deleted first.
        if (pgCode(error) !== "23503") {
          failures.push(error);
        }
      }
    }

    const replica: Replica = { cursor: 0, chats: new Map() };
    let writing = true;
    const puller = (async () => {
      while (writing) {
        applyPull(replica, await pullChanges(owner, replica.cursor));
        await new Promise((resolve) => setTimeout(resolve, 3));
      }
    })();
    await Promise.all(Array.from({ length: 80 }, (_, step) => write(step)));
    writing = false;
    await puller;
    await pullUntilDone(owner, replica);

    expect(failures).toEqual([]);
    const full: Replica = { cursor: 0, chats: new Map() };
    await pullUntilDone(owner, full);
    expect(sorted(replica.chats)).toEqual(sorted(full.chats));
    expect(replica.cursor).toBe(full.cursor);

    const live = await db
      .select({ id: chat.id, title: chat.title })
      .from(chat)
      .where(eq(chat.userId, owner.id));
    expect(
      sorted(full.chats).map((entry) => ({ id: entry.id, title: entry.title })),
    ).toEqual(live.sort((a, b) => a.id.localeCompare(b.id)));
    expect(full.cursor).toBe((await cursorOf(owner.id))?.version);
  }, 60_000);

  it("never deadlocks a message-then-chat save against a chat update", async () => {
    const owner = await createUser("deadlock");
    const chatId = await insertChat(owner.id);
    const answerId = await insertMessage(chatId, { role: "assistant" });
    const failures: unknown[] = [];
    for (let round = 0; round < 25; round++) {
      // A turn's final save (message, then chat) against `markChatRead`.
      const save = db.transaction(async (tx) => {
        await tx
          .update(message)
          .set({ status: "completed", updatedAt: new Date() })
          .where(eq(message.id, answerId));
        await tx.execute(pause(15));
        await tx
          .update(chat)
          .set({ activeRunId: null, lastMessageAt: new Date() })
          .where(eq(chat.id, chatId));
      });
      const read = (async () => {
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 8));
        await db.transaction(async (tx) => {
          await tx
            .update(chat)
            .set({ lastReadAt: new Date() })
            .where(eq(chat.id, chatId));
          await tx.execute(pause(15));
        });
      })();
      for (const result of await Promise.allSettled([save, read])) {
        if (result.status === "rejected") {
          failures.push(pgCode(result.reason) ?? result.reason);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});

describe("deletions", () => {
  it("a deleted chat is in `deleted` exactly once, its messages' cascade adds nothing", async () => {
    const owner = await createUser("delete");
    const chatId = await insertChat(owner.id);
    const question = await insertMessage(chatId);
    const answer = await insertMessage(chatId, {
      role: "assistant",
      parentId: question,
    });
    await db
      .update(chat)
      .set({ selectedLeafId: answer })
      .where(eq(chat.id, chatId));
    await db.insert(messageFeedback).values({
      messageId: answer,
      chatId,
      userId: owner.id,
      rating: "up",
    });
    const before = (await cursorOf(owner.id))?.version ?? 0;

    expect(await deleteChat(owner.id, chatId)).toBe(true);

    // One change: the chat's tombstone.
    expect((await cursorOf(owner.id))?.version).toBe(before + 1);
    expect(await stateOf(owner.id, chatId)).toMatchObject({
      deleted: true,
      version: before + 1,
    });
    const pulled = await pullChanges(owner, before);
    expect(pulled.deleted.filter((entry) => entry === chatId)).toHaveLength(1);
    expect(pulled.chats.map((entry) => entry.id)).not.toContain(chatId);
    // From nothing there is nothing to delete.
    expect((await pullChanges(owner, 0)).deleted).toEqual([]);
  });

  it("deleting the account leaves no feed behind", async () => {
    const owner = await createUser("account");
    const chatId = await insertChat(owner.id);
    const question = await insertMessage(chatId);
    await db.insert(chatShare).values({
      chatId,
      userId: owner.id,
      leafMessageId: question,
    });
    expect(await cursorOf(owner.id)).toBeDefined();

    await db.delete(user).where(eq(user.id, owner.id));

    expect(
      await db.select().from(syncState).where(eq(syncState.userId, owner.id)),
    ).toEqual([]);
    expect(await cursorOf(owner.id)).toBeUndefined();
  });
});

describe("reset", () => {
  it("resets a cursor ahead of the database and one below the pruned floor", async () => {
    const owner = await createUser("reset");
    const kept = await insertChat(owner.id, "Kept");
    const doomed = await insertChat(owner.id, "Doomed");
    const current = (await cursorOf(owner.id))?.version ?? 0;

    const ahead = await pullChanges(owner, current + 5);
    expect(ahead.reset).toBe(true);
    expect(ahead.chats.map((entry) => entry.id).sort()).toEqual(
      [kept, doomed].sort(),
    );
    expect(ahead.cursor).toBe(current);
    expect((await pullChanges(owner, current)).reset).toBe(false);

    const early = current; // A replica that saw both chats, not the delete.
    await deleteChat(owner.id, doomed);
    const tombstone = (await stateOf(owner.id, doomed))?.version ?? 0;
    await db
      .update(syncState)
      .set({
        updatedAt: new Date(Date.now() - SYNC_TOMBSTONE_RETENTION_MS - 60_000),
      })
      .where(eq(syncState.entityId, doomed));
    expect(await pruneSyncTombstones()).toBeGreaterThanOrEqual(1);
    expect(await stateOf(owner.id, doomed)).toBeUndefined();
    expect((await cursorOf(owner.id))?.floor).toBe(tombstone);

    const behind = await pullChanges(owner, early);
    expect(behind.reset).toBe(true);
    expect(behind.chats.map((entry) => entry.id)).toEqual([kept]);
    expect((await pullChanges(owner, tombstone)).reset).toBe(false);
    // A fresh replica is never "behind".
    expect((await pullChanges(owner, 0)).reset).toBe(false);
  });
});

describe("which changes move which version", () => {
  it("bumps version on every change and contentVersion only for content", async () => {
    const owner = await createUser("versions");
    const chatId = await insertChat(owner.id);
    const question = await insertMessage(chatId);
    const answer = await insertMessage(chatId, {
      role: "assistant",
      parentId: question,
    });
    const other = await insertMessage(chatId, {
      role: "assistant",
      parentId: question,
    });
    let last = await stateOf(owner.id, chatId);

    async function expectBump(content: boolean) {
      const next = await stateOf(owner.id, chatId);
      expect(next?.version).toBeGreaterThan(last?.version ?? 0);
      if (content) {
        expect(next?.contentVersion).toBe(next?.version);
      } else {
        expect(next?.contentVersion).toBe(last?.contentVersion);
      }
      last = next;
    }

    expect(await renameChat(owner.id, chatId, "Renamed")).toBe(true);
    await expectBump(false);
    await db.insert(chatShare).values({
      chatId,
      userId: owner.id,
      leafMessageId: answer,
    });
    await expectBump(false);
    await db
      .update(chatShare)
      .set({ isPublic: true })
      .where(eq(chatShare.chatId, chatId));
    await expectBump(false);
    expect((await pullChanges(owner, 0)).chats[0]?.sharing).toBe("public");
    await db.insert(messageFeedback).values({
      messageId: answer,
      chatId,
      userId: owner.id,
      rating: "down",
    });
    await expectBump(true);
    await db
      .update(messageFeedback)
      .set({ rating: "up" })
      .where(eq(messageFeedback.messageId, answer));
    await expectBump(true);
    await insertMessage(chatId, { parentId: answer });
    await expectBump(true);
    expect(await selectBranch(owner.id, chatId, other)).toBe(true);
    await expectBump(true);
    await db
      .update(chat)
      .set({ activeRunId: "wrun_test_active" })
      .where(eq(chat.id, chatId));
    await expectBump(true);
    await db
      .update(chat)
      .set({ pinnedAt: new Date(), lastReadAt: new Date() })
      .where(eq(chat.id, chatId));
    await expectBump(false);
    await db.delete(chatShare).where(eq(chatShare.chatId, chatId));
    await expectBump(false);
  });
});

describe("applyMutations", () => {
  it("applies each edit to the session user's chat only", async () => {
    const owner = await createUser("mutations");
    const stranger = await createUser("mutations-stranger");
    const chatId = await insertChat(owner.id);
    const question = await insertMessage(chatId);
    const first = await insertMessage(chatId, {
      role: "assistant",
      parentId: question,
    });
    await insertMessage(chatId, { role: "assistant", parentId: question });
    const theirs = await insertChat(stranger.id, "Not yours");
    const doomed = await insertChat(owner.id);
    const ids = Array.from({ length: 12 }, () => id());

    const results = await applyMutations(owner, [
      {
        id: ids[0],
        name: "chat.rename",
        args: { chatId, title: "  New   name " },
      },
      { id: ids[1], name: "chat.pin", args: { chatId, pinned: true } },
      { id: ids[2], name: "chat.archive", args: { chatId, archived: true } },
      { id: ids[3], name: "chat.read", args: { chatId } },
      {
        id: ids[4],
        name: "chat.branch",
        args: { chatId, messageId: first },
      },
      { id: ids[5], name: "chat.delete", args: { chatId: doomed } },
      // Sent again: the chat is gone, the delete is done.
      { id: ids[6], name: "chat.delete", args: { chatId: doomed } },
      { id: ids[7], name: "chat.rename", args: { chatId: theirs, title: "x" } },
      { id: ids[8], name: "chat.delete", args: { chatId: theirs } },
      { id: ids[9], name: "chat.delete", args: { chatId: id() } },
      { id: ids[10], name: "chat.explode", args: { chatId } },
      { name: "chat.pin", args: { chatId, pinned: false } },
      { id: ids[11], name: "chat.pin", args: { chatId: "nope", pinned: 1 } },
    ]);
    expect(results).toEqual([
      { id: ids[0], ok: true },
      { id: ids[1], ok: true },
      { id: ids[2], ok: true },
      { id: ids[3], ok: true },
      { id: ids[4], ok: true },
      { id: ids[5], ok: true },
      { id: ids[6], ok: true },
      { id: ids[7], ok: false, code: "not-found" },
      { id: ids[8], ok: false, code: "not-found" },
      { id: ids[9], ok: false, code: "not-found" },
      { id: ids[10], ok: false, code: "invalid" },
      { id: ids[11], ok: false, code: "invalid" },
    ]);
    const [row] = await db.select().from(chat).where(eq(chat.id, chatId));
    expect(row).toMatchObject({ title: "New name", selectedLeafId: first });
    expect(row?.pinnedAt).not.toBeNull();
    expect(row?.archivedAt).not.toBeNull();
    expect(row?.lastReadAt).not.toBeNull();
    const [untouched] = await db.select().from(chat).where(eq(chat.id, theirs));
    expect(untouched?.title).toBe("Not yours");
    // A stranger's retried delete of the owner's deleted chat is not theirs.
    expect(
      await applyMutations(stranger, [
        { id: ids[0], name: "chat.delete", args: { chatId: doomed } },
      ]),
    ).toEqual([{ id: ids[0], ok: false, code: "not-found" }]);
  });

  it("stops at the first edit over the rate limit; reading is not limited", async () => {
    const owner = await createUser("mutations-limit");
    const chatId = await insertChat(owner.id);
    await consumeRateLimit(
      `action:chat-edit:${owner.id}`,
      CHAT_EDIT_RATE_LIMIT,
      CHAT_EDIT_RATE_LIMIT.max,
    );
    const ids = [id(), id(), id()];
    expect(
      await applyMutations(owner, [
        { id: ids[0], name: "chat.read", args: { chatId } },
        { id: ids[1], name: "chat.pin", args: { chatId, pinned: true } },
        { id: ids[2], name: "chat.read", args: { chatId } },
      ]),
    ).toEqual([
      { id: ids[0], ok: true },
      { id: ids[1], ok: false, code: "rate-limited" },
    ]);
    const [row] = await db.select().from(chat).where(eq(chat.id, chatId));
    expect(row?.pinnedAt).toBeNull();
  });
});

describe("the listener", () => {
  it("pokes the user's subscribers when their chats change", async () => {
    const owner = await createUser("listener");
    const stranger = await createUser("listener-stranger");
    let pokes = 0;
    let strangerPokes = 0;
    const stop = subscribe(owner.id, () => {
      pokes += 1;
    });
    const stopStranger = subscribe(stranger.id, () => {
      strangerPokes += 1;
    });
    // The first connect pokes everyone once.
    await vi.waitFor(() => expect(pokes).toBeGreaterThan(0), {
      timeout: 5000,
    });
    const before = pokes;
    const strangerBefore = strangerPokes;
    await insertChat(owner.id);
    await vi.waitFor(() => expect(pokes).toBeGreaterThan(before), {
      timeout: 5000,
    });
    expect(strangerPokes).toBe(strangerBefore);
    stop();
    stopStranger();
  });
});

describe("a message sent again", () => {
  function post(chatId: string, messageId: string): Request {
    return new Request(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: chatId,
        trigger: "submit-message",
        message: {
          id: messageId,
          role: "user",
          parts: [{ type: "text", text: "hello" }],
        },
      }),
    });
  }

  it("follows the turn the first POST started, and is a duplicate once it ended", async () => {
    const owner = await createUser("retry");
    const chatId = id();
    const messageId = id();
    const first = await startChatTurn(post(chatId, messageId), owner);
    expect(first.status).toBe(200);
    await first.body?.cancel();
    const runId = first.headers.get("x-workflow-run-id");
    expect(runId).toBeTruthy();

    const again = await startChatTurn(post(chatId, messageId), owner);
    expect(again.status).toBe(200);
    await again.body?.cancel();
    expect(again.headers.get("x-workflow-run-id")).toBe(runId);
    const runs = await db.select().from(run).where(eq(run.chatId, chatId));
    expect(runs.map((row) => row.id)).toEqual([runId]);
    expect(
      await db
        .select({ id: message.id })
        .from(message)
        .where(eq(message.chatId, chatId)),
    ).toHaveLength(2);

    // Another message id of the same chat is not this turn's.
    const otherChat = await insertChat(owner.id);
    const stored = await insertMessage(otherChat);
    const foreign = await startChatTurn(post(chatId, stored), owner);
    expect(foreign.status).toBe(409);

    // The turn ended: a plain duplicate.
    await db
      .update(chat)
      .set({ activeRunId: null, activeMessageId: null })
      .where(eq(chat.id, chatId));
    const late = await startChatTurn(post(chatId, messageId), owner);
    expect(late.status).toBe(409);
    expect(JSON.stringify(await late.json())).toContain("duplicate-message");
    expect(
      await db
        .select({ id: run.id })
        .from(run)
        .where(inArray(run.chatId, [chatId, otherChat])),
    ).toHaveLength(1);
  });
});

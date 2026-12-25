import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { attachment, branchAttachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import {
  charge,
  chat,
  chatCompaction,
  message,
  modelCall,
  run,
} from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import { branchChat } from "@/lib/ai/chat/branch-chat";
import { branchedToolOutputs } from "@/lib/ai/chat/branched-tools";
import {
  lastAnswerCallAt,
  latestCompaction,
} from "@/lib/ai/chat/compaction-store";
import { deleteChat, loadChat } from "@/lib/ai/chat/data";
import { toModelHistory } from "@/lib/ai/chat/history";
import { assertKnownUrl } from "@/lib/ai/tools/web-store";
import { findServableAttachment } from "@/lib/attachments/store";
import { attachmentUrl } from "@/lib/attachments/url";
import { findSharedImage } from "@/lib/sharing/viewer";
import { newAttachmentKey } from "@/lib/storage/keys";
import { getObject, putObject } from "@/lib/storage/s3";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Branching off a chat against the real database and storage: what the copy
 * holds, what it leaves behind (runs, charges, ratings, other versions),
 * and files shared between a chat and its branches as chats are deleted.
 */

const FULL = { showUsage: true };
const id = () => crypto.randomUUID();
const users: string[] = [];

async function createUser(label: string) {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  users.push(row.id);
  return row.id;
}

/** A stored file of `messageId`; its object really exists. */
async function addFile(owner: string, chatId: string, messageId: string) {
  const fileId = id();
  const key = newAttachmentKey(owner);
  await putObject({
    key,
    body: new Uint8Array([1, 2, 3]),
    contentType: "text/plain",
    contentLength: 3,
  });
  await db.insert(attachment).values({
    id: fileId,
    userId: owner,
    storageKey: key,
    filename: "notes.txt",
    mediaType: "text/plain",
    byteSize: 3,
    contentHash: "0".repeat(64),
    status: "ready",
    chatId,
    messageId,
  });
  return { fileId, key };
}

/** q1 → (a1 | a1b), a1 → q2 → a2; a2 is on screen. */
async function seedChat(owner: string, title: string | null = "Trip") {
  const ids = {
    chatId: id(),
    q1: id(),
    a1: id(),
    a1b: id(),
    q2: id(),
    a2: id(),
    runId: `wrun_test_${id()}`,
  };
  await db.insert(chat).values({
    id: ids.chatId,
    userId: owner,
    title,
    modelId: "claude-opus-5-6",
    effort: "medium",
    pinnedAt: new Date(),
    archivedAt: new Date(),
  });
  const file = await addFile(owner, ids.chatId, ids.q1);
  const done = { status: "completed", runId: ids.runId };
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 9, minute));
  const row = (
    values: Pick<typeof message.$inferInsert, "id" | "role" | "parts"> &
      Partial<typeof message.$inferInsert>,
  ): typeof message.$inferInsert => ({
    chatId: ids.chatId,
    status: "completed",
    ...values,
  });
  await db.insert(message).values([
    row({
      id: ids.q1,
      role: "user",
      parts: [
        { type: "file", url: attachmentUrl(file.fileId), mediaType: "x/y" },
        { type: "text", text: "Where to?" },
      ],
      createdAt: at(1),
    }),
    row({
      id: ids.a1,
      parentId: ids.q1,
      role: "assistant",
      parts: [
        {
          type: "reasoning",
          text: "thinking",
          state: "done",
          providerMetadata: { anthropic: { signature: "signed==" } },
        },
        {
          type: "tool-searchWeb",
          toolCallId: "toolu_1",
          state: "output-available",
          input: { query: "lisbon" },
          output: { results: [{ url: "https://lisbon.example.com/guide" }] },
        },
        { type: "text", text: "Lisbon." },
      ],
      metadata: { ...done, usage: { totalTokens: 9, creditMicros: 5 } },
      createdAt: at(2),
    }),
    row({
      id: ids.a1b,
      parentId: ids.q1,
      role: "assistant",
      parts: [{ type: "text", text: "Porto." }],
      metadata: done,
      createdAt: at(3),
    }),
    row({
      id: ids.q2,
      parentId: ids.a1,
      role: "user",
      parts: [{ type: "text", text: "How long?" }],
      createdAt: at(4),
    }),
    row({
      id: ids.a2,
      parentId: ids.q2,
      role: "assistant",
      parts: [{ type: "text", text: "Three days." }],
      metadata: done,
      createdAt: at(5),
    }),
  ]);
  await db
    .update(chat)
    .set({ selectedLeafId: ids.a2 })
    .where(eq(chat.id, ids.chatId));
  await db.insert(run).values({
    id: ids.runId,
    chatId: ids.chatId,
    userId: owner,
    assistantMessageId: ids.a1,
    trigger: "submit",
    requestedModelId: "claude-opus-5-6",
    effort: "medium",
    status: "completed",
  });
  await db.insert(modelCall).values({
    runId: ids.runId,
    userId: owner,
    callKey: id(),
    stepId: "s",
    attempt: 1,
    requestedModelId: "claude-opus-5-6",
    servedModelId: "claude-opus-5-6",
    creditMicros: 5,
    startedAt: at(2),
  });
  await db.insert(messageFeedback).values({
    messageId: ids.a1,
    chatId: ids.chatId,
    userId: owner,
    rating: "up",
  });
  await db.insert(chatCompaction).values({
    chatId: ids.chatId,
    messageId: ids.q2,
    runId: ids.runId,
    modelId: "claude-opus-5-6",
    summary: "They want a trip.",
    signature: "summary==",
  });
  return { ...ids, ...file };
}

async function branched(
  owner: string,
  chatId: string,
  messageId: string,
  locale: "en" | "bn" = "en",
): Promise<string> {
  const result = await branchChat(owner, chatId, messageId, locale);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result.chatId;
}

async function load(owner: string, chatId: string) {
  const loaded = await loadChat(owner, chatId, FULL);
  if (!loaded) {
    throw new Error("no chat");
  }
  return loaded;
}

const exists = async (key: string) =>
  (await getObject(key as Parameters<typeof getObject>[0])) !== null;

let alice: string;
let bob: string;

beforeAll(async () => {
  alice = await createUser("branch-alice");
  bob = await createUser("branch-bob");
});

afterAll(async () => {
  await deleteUsersAndCalls(users);
  await closeDb();
});

describe("branchChat", () => {
  it("copies the conversation up to the answer, and nothing after it", async () => {
    const source = await seedChat(alice);
    const before = await load(alice, source.chatId);
    const copy = await load(
      alice,
      await branched(alice, source.chatId, source.a1),
    );

    expect(copy.uiMessages.map((entry) => entry.parts)).toEqual(
      before.uiMessages.slice(0, 2).map((entry) => entry.parts),
    );
    const known = new Set([source.q1, source.a1]);
    for (const entry of copy.messages) {
      expect(known.has(entry.message.id)).toBe(false);
      // Not the other version of the answer either.
      expect(entry.siblingCount).toBe(1);
      expect(entry.message.metadata?.branched).toBe(true);
      expect(entry.message.metadata?.runId).toBeUndefined();
    }
    expect(copy.branchedFrom).toEqual({
      chatId: source.chatId,
      messageId: source.a1,
      title: "Trip",
    });
    expect(copy.chat).toMatchObject({
      title: "Branch · Trip",
      pinned: false,
      archived: false,
      unread: false,
      running: false,
      sharing: null,
    });
    // The original is as it was.
    expect(await load(alice, source.chatId)).toEqual(before);
  });

  it("gives the model the same history, byte for byte, summary included", async () => {
    const source = await seedChat(alice);
    const copyId = await branched(alice, source.chatId, source.a2);
    const historyOf = async (chatId: string) => {
      const { uiMessages } = await load(alice, chatId);
      const compaction = await latestCompaction(chatId, uiMessages);
      return {
        summary: compaction?.summary,
        plain: JSON.stringify(await toModelHistory(uiMessages)),
        compacted: JSON.stringify(
          await toModelHistory(uiMessages, { compaction }),
        ),
      };
    };
    const original = await historyOf(source.chatId);
    expect(original.summary).toBe("They want a trip.");
    expect(await historyOf(copyId)).toEqual(original);
  });

  it("charges nothing and copies no run or rating", async () => {
    const owner = await createUser("branch-free");
    const source = await seedChat(owner);
    const spent = () =>
      db
        .select({
          total: sql<string>`coalesce(sum(${charge.creditMicros}), 0)`,
        })
        .from(charge)
        .where(eq(charge.userId, owner));
    const before = await spent();
    const copyId = await branched(owner, source.chatId, source.a2);
    expect(await spent()).toEqual(before);
    expect(await db.select().from(run).where(eq(run.chatId, copyId))).toEqual(
      [],
    );
    expect(
      await db
        .select()
        .from(messageFeedback)
        .where(eq(messageFeedback.chatId, copyId)),
    ).toEqual([]);
  });

  it("branches off the other version of an answer", async () => {
    const source = await seedChat(alice);
    const copy = await load(
      alice,
      await branched(alice, source.chatId, source.a1b),
    );
    expect(copy.uiMessages.at(-1)?.parts).toEqual([
      { type: "text", text: "Porto." },
    ]);
  });

  it("names a branch of a branch as the next one, from its own parent", async () => {
    const owner = await createUser("branch-names");
    const source = await seedChat(owner);
    const first = await load(
      owner,
      await branched(owner, source.chatId, source.a2),
    );
    const leaf = first.uiMessages.at(-1)?.id ?? "";
    const second = await load(
      owner,
      await branched(owner, first.chat.id, leaf),
    );
    expect(second.chat.title).toBe("Branch 2 · Trip");
    expect(second.branchedFrom).toMatchObject({
      chatId: first.chat.id,
      messageId: leaf,
      title: "Branch · Trip",
    });
    const third = await branched(owner, first.chat.id, leaf, "bn");
    expect((await load(owner, third)).chat.title).toBe("শাখা · Trip");
  });

  it("names a branch of a chat without a title after its first message", async () => {
    const source = await seedChat(alice, null);
    const copy = await load(
      alice,
      await branched(alice, source.chatId, source.a1),
    );
    expect(copy.chat.title).toBe("Branch · Where to?");
  });

  it("refuses what is not a finished answer of the user's own chat", async () => {
    const source = await seedChat(alice);
    const other = await seedChat(alice);
    const waiting = id();
    await db.insert(message).values({
      id: waiting,
      chatId: source.chatId,
      parentId: source.q2,
      role: "assistant",
      parts: [],
      // Moved on from: the column says completed, the answer still waits.
      status: "completed",
      metadata: { status: "awaiting-approval" },
    });
    const count = async () =>
      (await db.select({ id: chat.id }).from(chat)).length;
    const before = await count();
    for (const [owner, chatId, messageId] of [
      [bob, source.chatId, source.a1],
      [alice, source.chatId, source.q2],
      [alice, source.chatId, other.a1],
      [alice, source.chatId, waiting],
      [alice, source.chatId, id()],
      [alice, id(), source.a1],
      [alice, "nope", source.a1],
    ] as const) {
      expect(await branchChat(owner, chatId, messageId, "en")).toEqual({
        ok: false,
        reason: "not-found",
      });
    }
    expect(await count()).toBe(before);
  });

  it("waits for an answer that is still being saved", async () => {
    const source = await seedChat(alice);
    await db
      .update(message)
      .set({ status: "streaming" })
      .where(eq(message.id, source.a2));
    let settled = false;
    const pending = branchChat(alice, source.chatId, source.a2, "en").finally(
      () => {
        settled = true;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(settled).toBe(false);
    await db
      .update(message)
      .set({ status: "completed" })
      .where(eq(message.id, source.a2));
    expect(await pending).toMatchObject({ ok: true });
  });

  it("gives branches made at the same moment names of their own", async () => {
    const owner = await createUser("branch-parallel");
    const source = await seedChat(owner);
    const made = await Promise.all(
      [1, 2, 3].map(() => branched(owner, source.chatId, source.a1)),
    );
    const titles = await Promise.all(
      made.map(async (chatId) => (await load(owner, chatId)).chat.title),
    );
    expect(titles.sort()).toEqual([
      "Branch 2 · Trip",
      "Branch 3 · Trip",
      "Branch · Trip",
    ]);
  });

  it("knows when the original last asked the model, through every branch", async () => {
    const source = await seedChat(alice);
    const calledAt = await lastAnswerCallAt(source.chatId, {
      id: source.a1,
      branched: false,
    });
    expect(calledAt).not.toBeNull();
    let chatId = source.chatId;
    let leaf = source.a1;
    for (let depth = 0; depth < 2; depth++) {
      chatId = await branched(alice, chatId, leaf);
      leaf = (await load(alice, chatId)).uiMessages.at(-1)?.id ?? "";
      expect(
        await lastAnswerCallAt(chatId, { id: leaf, branched: true }),
      ).toEqual(calledAt);
    }
  });

  it("lets the web tools read what the chat found before the branch", async () => {
    const source = await seedChat(alice);
    const chatId = await branched(alice, source.chatId, source.a1);
    const context = {
      userId: alice,
      chatId,
      runId: "none",
      messageId: id(),
      toolCallId: "t",
      toolName: "readWebPage",
      attempt: 1,
      timeZone: null,
    } as const;
    expect(
      await assertKnownUrl(context, "https://lisbon.example.com/guide"),
    ).toBe("https://lisbon.example.com/guide");
    await expect(
      assertKnownUrl(context, "https://elsewhere.example.com"),
    ).rejects.toThrow("Only pages whose address appeared");
    expect(
      await branchedToolOutputs({ chatId, userId: bob }, ["searchWeb"]),
    ).toEqual([]);
  });
});

describe("files of a branch", () => {
  const servable = (fileId: string, chatId: string) =>
    findServableAttachment({ id: fileId, userId: alice, chatId });

  it("come along with an edited version of the message they were sent with", async () => {
    const source = await seedChat(alice);
    const edited = id();
    const answer = id();
    // The file stays linked to the first version.
    await db.insert(message).values([
      {
        id: edited,
        chatId: source.chatId,
        role: "user",
        status: "completed",
        parts: [
          { type: "file", url: attachmentUrl(source.fileId), mediaType: "x/y" },
          { type: "text", text: "Where to, by train?" },
        ],
      },
      {
        id: answer,
        chatId: source.chatId,
        parentId: edited,
        role: "assistant",
        status: "completed",
        metadata: { status: "completed" },
        parts: [{ type: "text", text: "Rome." }],
      },
    ]);
    const branch = await branched(alice, source.chatId, answer);
    expect(await servable(source.fileId, branch)).not.toBeNull();
    await deleteChat(alice, source.chatId);
    expect(await servable(source.fileId, branch)).not.toBeNull();
    expect(await exists(source.key)).toBe(true);
    await deleteChat(alice, branch);
    expect(await exists(source.key)).toBe(false);
  });

  it("are shared, and outlive the chat they came from", async () => {
    const source = await seedChat(alice);
    const first = await branched(alice, source.chatId, source.a1);
    const leaf = (await load(alice, first)).uiMessages.at(-1)?.id ?? "";
    const second = await branched(alice, first, leaf);
    for (const chatId of [source.chatId, first, second]) {
      expect(await servable(source.fileId, chatId)).not.toBeNull();
    }
    expect(await servable(source.fileId, id())).toBeNull();
    // One stored file, whatever the number of branches.
    expect(
      await db
        .select()
        .from(attachment)
        .where(inArray(attachment.id, [source.fileId])),
    ).toHaveLength(1);

    await deleteChat(alice, source.chatId);
    expect((await load(alice, first)).branchedFrom).toBeNull();
    for (const chatId of [first, second]) {
      expect(await servable(source.fileId, chatId)).not.toBeNull();
    }
    await deleteChat(alice, first);
    expect(await servable(source.fileId, second)).not.toBeNull();
    expect(await exists(source.key)).toBe(true);

    // The last chat takes it along.
    await deleteChat(alice, second);
    expect(await exists(source.key)).toBe(false);
    expect(
      await db
        .select()
        .from(branchAttachment)
        .where(eq(branchAttachment.attachmentId, source.fileId)),
    ).toEqual([]);
  });

  it("show to the viewers of a shared branch, only up to its snapshot", async () => {
    const source = await seedChat(alice);
    await db
      .update(attachment)
      .set({ mediaType: "image/webp" })
      .where(eq(attachment.id, source.fileId));
    const copyId = await branched(alice, source.chatId, source.a1);
    const leafMessageId = (await load(alice, copyId)).uiMessages.at(-1)?.id;
    const share = {
      id: id(),
      chatId: copyId,
      ownerId: alice,
      ownerName: "Alice",
      chatTitle: null,
      leafMessageId: leafMessageId ?? "",
      isPublic: true,
      snapshotAt: new Date(),
    };
    expect(await findSharedImage(share, source.fileId)).not.toBeNull();
    // Another chat of the owner's, which does not use the file.
    const other = await seedChat(alice);
    expect(
      await findSharedImage(
        { ...share, chatId: other.chatId, leafMessageId: other.a2 },
        source.fileId,
      ),
    ).toBeNull();
  });

  it("stay with the original when the branch is deleted", async () => {
    const source = await seedChat(alice);
    const copy = await branched(alice, source.chatId, source.a1);
    await deleteChat(alice, copy);
    expect(await servable(source.fileId, source.chatId)).not.toBeNull();
    expect(await exists(source.key)).toBe(true);
  });

  it("are neither lost nor left behind when both go at once", async () => {
    for (let round = 0; round < 8; round++) {
      const source = await seedChat(alice);
      const copy = await branched(alice, source.chatId, source.a1);
      await Promise.all([
        deleteChat(alice, source.chatId),
        deleteChat(alice, copy),
      ]);
      expect(await exists(source.key)).toBe(false);
    }
  });

  it("do not deadlock with a branch being deleted in another order", async () => {
    const source = await seedChat(alice);
    // Rows laid out against the order of their ids.
    const files = [
      await addFile(alice, source.chatId, source.q1),
      await addFile(alice, source.chatId, source.q1),
    ].sort((a, b) => (a.fileId < b.fileId ? 1 : -1));
    const copy = await branched(alice, source.chatId, source.a1);
    const uses = await db
      .delete(branchAttachment)
      .where(eq(branchAttachment.chatId, copy))
      .returning();
    for (const use of uses.sort((a, b) =>
      a.attachmentId < b.attachmentId ? 1 : -1,
    )) {
      await db.insert(branchAttachment).values(use);
    }
    const middle = uses.map((use) => use.attachmentId).sort()[1] ?? "";
    // Holding one row stops both deletions half-way.
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = db.transaction(async (tx) => {
      await tx
        .select()
        .from(branchAttachment)
        .where(eq(branchAttachment.attachmentId, middle))
        .for("update");
      await released;
    });
    const deleting = [deleteChat(alice, source.chatId)];
    await new Promise((resolve) => setTimeout(resolve, 200));
    deleting.push(deleteChat(alice, copy));
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    await held;
    expect(await Promise.all(deleting)).toEqual([true, true]);
    for (const file of [source, ...files]) {
      expect(await exists(file.key)).toBe(false);
    }
  });

  it("survive a branch made while the original is being deleted", async () => {
    for (let round = 0; round < 8; round++) {
      const source = await seedChat(alice);
      const [result] = await Promise.all([
        branchChat(alice, source.chatId, source.a1, "en"),
        deleteChat(alice, source.chatId),
      ]);
      expect(await exists(source.key)).toBe(result.ok);
      if (result.ok) {
        expect(await servable(source.fileId, result.chatId)).not.toBeNull();
      }
    }
  });
});

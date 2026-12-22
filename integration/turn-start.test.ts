import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { chat, message, run, turnStart } from "@/db/schema/chat";
import { claimTurnStart, releaseTurnStart } from "@/lib/ai/chat/chat-store";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import {
  MAX_CONCURRENT_RUNS_PER_USER,
  TURN_START_TTL_MS,
} from "@/lib/ai/limits";
import {
  MAX_CONVERSATION_ATTACHMENT_BYTES,
  MAX_CONVERSATION_PDF_PAGES,
} from "@/lib/attachments/limits";
import type { SessionUser } from "@/lib/auth/session";
import { BASE, deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * The concurrency cap's check-and-claim (`claimTurnStart`): parallel starts
 * of one user are counted one after another, running runs count, released
 * and expired claims do not.
 *
 * The conversation's attachment budget: a turn whose history carries more
 * PDF pages or bytes than one model request can hold is refused before
 * anything is claimed or written, whichever way it starts. A turn at the
 * limit passes the check; the user's concurrency slots are kept full, so it
 * is refused by the next check instead (`concurrency-limit`) and no run is
 * started.
 */

const userIds: string[] = [];

async function seedUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

async function seedRunningRun(userId: string): Promise<string> {
  const chatId = crypto.randomUUID();
  const answerId = crypto.randomUUID();
  await db
    .insert(chat)
    .values({ id: chatId, userId, modelId: "m", effort: "medium" });
  await db.insert(message).values({
    id: answerId,
    chatId,
    role: "assistant",
    parts: [],
    status: "streaming",
  });
  await db.insert(run).values({
    id: `wrun_test_${crypto.randomUUID()}`,
    chatId,
    userId,
    assistantMessageId: answerId,
    trigger: "submit",
    requestedModelId: "m",
    effort: "medium",
  });
  return chatId;
}

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("claimTurnStart", () => {
  it("lets exactly the cap through when many start at once", async () => {
    const userId = await seedUser("claim-race");
    const claims = await Promise.all(
      Array.from({ length: 25 }, () => claimTurnStart(userId)),
    );
    expect(claims.filter(Boolean)).toHaveLength(MAX_CONCURRENT_RUNS_PER_USER);
    // Another user is not affected.
    expect(await claimTurnStart(await seedUser("claim-other"))).toBeTruthy();
  });

  it("counts running runs, and frees released and expired claims", async () => {
    const userId = await seedUser("claim-runs");
    await seedRunningRun(userId);
    const first = await claimTurnStart(userId);
    const second = await claimTurnStart(userId);
    expect(first && second).toBeTruthy();
    expect(await claimTurnStart(userId)).toBeNull();

    await releaseTurnStart(first ?? "");
    const third = await claimTurnStart(userId);
    expect(third).toBeTruthy();
    expect(await claimTurnStart(userId)).toBeNull();

    // A claim left by a process that died mid-start stops counting.
    await db
      .update(turnStart)
      .set({ createdAt: new Date(Date.now() - TURN_START_TTL_MS - 1000) })
      .where(eq(turnStart.id, third ?? ""));
    expect(await claimTurnStart(userId)).toBeTruthy();
    const rows = await db
      .select({ id: turnStart.id })
      .from(turnStart)
      .where(eq(turnStart.userId, userId));
    expect(rows.map((row) => row.id)).not.toContain(third);
  });
});

describe("the conversation's attachment budget", () => {
  const id = () => crypto.randomUUID();
  const MIB = 1024 * 1024;

  function sessionUser(userId: string, isAdmin = false): SessionUser {
    return {
      id: userId,
      name: "budget",
      email: `${userId}@example.com`,
      image: null,
      emailVerified: true,
      twoFactorEnabled: isAdmin,
      createdAt: new Date(),
      isAdmin,
      adminNeedsTwoFactor: false,
    };
  }

  /** A user whose concurrency slots are all taken by running runs. */
  async function busyUser(label: string) {
    const userId = await seedUser(label);
    const busyChats: string[] = [];
    for (let i = 0; i < MAX_CONCURRENT_RUNS_PER_USER; i++) {
      busyChats.push(await seedRunningRun(userId));
    }
    return { userId, busyChats };
  }

  /** A ready attachment as the model reads it (no stored object needed). */
  async function seedAttachment(
    userId: string,
    { bytes, pages }: { bytes: number; pages: number | null },
  ): Promise<string> {
    const attachmentId = id();
    await db.insert(attachment).values({
      id: attachmentId,
      userId,
      storageKey: `test/${attachmentId}`,
      filename: "file.pdf",
      mediaType: pages === null ? "text/plain" : "application/pdf",
      byteSize: bytes,
      pageCount: pages,
      contentHash: "0".repeat(64),
      status: "ready",
    });
    return attachmentId;
  }

  const filePart = (attachmentId: string) => ({
    type: "file",
    mediaType: "application/pdf",
    filename: "file.pdf",
    url: `/api/attachments/${attachmentId}`,
  });

  function post(body: unknown): Request {
    return new Request(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  function submit(chatId: string, attachmentIds: string[]): Request {
    return post({
      id: chatId,
      trigger: "submit-message",
      message: {
        id: id(),
        role: "user" as const,
        parts: [
          { type: "text", text: "Read these" },
          ...attachmentIds.map(filePart),
        ],
      },
    });
  }

  /** A stored chat: one user message carrying the files, one answer. */
  async function seedChat(
    userId: string,
    attachmentIds: string[],
    answer: {
      status: (typeof message.$inferInsert)["status"];
      parts: unknown[];
    } = {
      status: "completed",
      parts: [{ type: "text", text: "Done." }],
    },
  ) {
    const chatId = id();
    const question = id();
    const reply = id();
    await db.insert(chat).values({
      id: chatId,
      userId,
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    await db.insert(message).values([
      {
        id: question,
        chatId,
        role: "user" as const,
        parts: [
          { type: "text", text: "Read these" },
          ...attachmentIds.map(filePart),
        ],
        status: "completed",
      },
      {
        id: reply,
        chatId,
        parentId: question,
        role: "assistant",
        parts: answer.parts,
        status: answer.status,
      },
    ]);
    await db
      .update(chat)
      .set({ selectedLeafId: reply })
      .where(eq(chat.id, chatId));
    return { chatId, question, reply };
  }

  function regenerate(chatId: string, messageId: string): Request {
    return post({ id: chatId, trigger: "regenerate-message", messageId });
  }

  async function expectRefused(response: Response) {
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: {
        code: "attachments-too-large",
        kind: "context-length",
        message: expect.stringMatching(/start a new chat/),
      },
    });
  }

  async function expectPassedBudget(response: Response) {
    expect(await response.json()).toMatchObject({
      error: { code: "concurrency-limit" },
    });
  }

  /** What a refused turn must not have left behind. */
  async function writesOf(userId: string) {
    const [claims, runs, chats, messages, linked] = await Promise.all([
      db.select().from(turnStart).where(eq(turnStart.userId, userId)),
      db.select({ id: run.id }).from(run).where(eq(run.userId, userId)),
      db.select({ id: chat.id }).from(chat).where(eq(chat.userId, userId)),
      db
        .select({ id: message.id, status: message.status })
        .from(message)
        .innerJoin(chat, eq(chat.id, message.chatId))
        .where(eq(chat.userId, userId)),
      db
        .select({ id: attachment.id })
        .from(attachment)
        .where(eq(attachment.userId, userId)),
    ]);
    return {
      claims: claims.length,
      runs: runs.length,
      chats: chats.map((row) => row.id).sort(),
      messages: messages.map((row) => `${row.id}:${row.status}`).sort(),
      linkedAttachments: linked.length,
    };
  }

  it("refuses a new message over the page limit and accepts one at it", async () => {
    const { userId } = await busyUser("budget-pages");
    const half = MAX_CONVERSATION_PDF_PAGES / 2;
    const a = await seedAttachment(userId, { bytes: MIB, pages: half });
    const b = await seedAttachment(userId, { bytes: MIB, pages: half });
    const over = await seedAttachment(userId, { bytes: MIB, pages: half + 1 });
    const before = await writesOf(userId);

    await expectRefused(
      await startChatTurn(submit(id(), [a, over]), sessionUser(userId)),
    );
    expect(await writesOf(userId)).toEqual(before);
    const unlinked = await db
      .select({ messageId: attachment.messageId })
      .from(attachment)
      .where(inArray(attachment.id, [a, over]));
    expect(unlinked.every((row) => row.messageId === null)).toBe(true);

    await expectPassedBudget(
      await startChatTurn(submit(id(), [a, b]), sessionUser(userId)),
    );
  });

  it("refuses a new message over the byte limit, an admin's too", async () => {
    const { userId } = await busyUser("budget-bytes");
    const half = MAX_CONVERSATION_ATTACHMENT_BYTES / 2;
    const a = await seedAttachment(userId, { bytes: half, pages: null });
    const b = await seedAttachment(userId, { bytes: half, pages: null });
    const over = await seedAttachment(userId, { bytes: half + 1, pages: null });
    const before = await writesOf(userId);

    await expectRefused(
      await startChatTurn(submit(id(), [a, over]), sessionUser(userId, true)),
    );
    expect(await writesOf(userId)).toEqual(before);
    await expectPassedBudget(
      await startChatTurn(submit(id(), [a, b]), sessionUser(userId)),
    );
  });

  it("counts the files already in the conversation, every time they were sent", async () => {
    const { userId } = await busyUser("budget-history");
    const big = await seedAttachment(userId, {
      bytes: MIB,
      pages: MAX_CONVERSATION_PDF_PAGES / 2,
    });
    const one = await seedAttachment(userId, { bytes: MIB, pages: 1 });
    // The stored conversation already carries `big` twice: at the limit.
    const stored = await seedChat(userId, [big, big]);
    const before = await writesOf(userId);

    // One more page in the new message is over.
    await expectRefused(
      await startChatTurn(submit(stored.chatId, [one]), sessionUser(userId)),
    );
    // A regenerate of the stored answer sends the stored history: at it.
    await expectPassedBudget(
      await startChatTurn(
        regenerate(stored.chatId, stored.reply),
        sessionUser(userId),
      ),
    );
    expect(await writesOf(userId)).toEqual(before);
  });

  it("refuses a regenerate and a continuation over the limit", async () => {
    const { userId } = await busyUser("budget-continue");
    const files = [
      await seedAttachment(userId, {
        bytes: MIB,
        pages: MAX_CONVERSATION_PDF_PAGES,
      }),
      await seedAttachment(userId, { bytes: MIB, pages: 1 }),
    ];
    const answered = await seedChat(userId, files);
    const waiting = await seedChat(userId, files, {
      status: "awaiting-approval",
      parts: [
        {
          type: "tool-requestApproval",
          toolCallId: "call_1",
          state: "approval-requested",
          input: { action: "Rewrite everything" },
          approval: { id: "approval_1" },
        },
      ],
    });
    const before = await writesOf(userId);

    await expectRefused(
      await startChatTurn(
        regenerate(answered.chatId, answered.reply),
        sessionUser(userId),
      ),
    );
    await expectRefused(
      await startChatTurn(
        post({
          id: waiting.chatId,
          trigger: "submit-message",
          message: {
            id: waiting.reply,
            role: "assistant",
            parts: [
              {
                type: "tool-requestApproval",
                toolCallId: "call_1",
                state: "approval-responded",
                approval: { id: "approval_1", approved: true },
              },
            ],
          },
        }),
        sessionUser(userId),
      ),
    );
    expect(await writesOf(userId)).toEqual(before);
  });

  it("never counts another user's attachments", async () => {
    const { userId } = await busyUser("budget-owner");
    const otherId = await seedUser("budget-stranger");
    const theirs = await seedAttachment(otherId, {
      bytes: MAX_CONVERSATION_ATTACHMENT_BYTES * 2,
      pages: MAX_CONVERSATION_PDF_PAGES * 2,
    });
    const mine = await seedAttachment(userId, {
      bytes: MIB,
      pages: MAX_CONVERSATION_PDF_PAGES,
    });
    // A stored message that names someone else's file (it is never sent:
    // the model step loads only the run owner's rows).
    const stored = await seedChat(userId, [theirs, mine]);

    await expectPassedBudget(
      await startChatTurn(
        regenerate(stored.chatId, stored.reply),
        sessionUser(userId),
      ),
    );
  });
});

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message } from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import {
  getChatFeedback,
  setMessageFeedbackComment,
  setMessageRating,
} from "@/lib/feedback/store";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Ratings of answers (`src/lib/feedback/store.ts`) against the real
 * database: only the owner of a chat rates its finished answers; anything
 * else is "not found" (null) and writes nothing.
 */

const id = () => crypto.randomUUID();

async function createUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({
      name: `Feedback ${label}`,
      email: uniqueEmail(label),
      emailVerified: true,
    })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  return row.id;
}

let alice: string;
let bob: string;

const seeded = {
  chatId: id(),
  question: id(),
  answer: id(),
  stopped: id(),
  failed: id(),
  streaming: id(),
  awaiting: id(),
  /** A second chat, deleted to check the cascade. */
  doomedChat: id(),
  doomedAnswer: id(),
};

async function seed() {
  alice = await createUser("feedback-alice");
  bob = await createUser("feedback-bob");
  await db.insert(chat).values([
    {
      id: seeded.chatId,
      userId: alice,
      modelId: "claude-opus-5-6",
      effort: "medium",
    },
    {
      id: seeded.doomedChat,
      userId: alice,
      modelId: "claude-opus-5-6",
      effort: "medium",
    },
  ]);
  const parts = (text: string) => [{ type: "text", text }];
  const answer = (
    messageId: string,
    status: typeof message.$inferInsert.status,
    chatId = seeded.chatId,
  ): typeof message.$inferInsert => ({
    id: messageId,
    chatId,
    parentId: chatId === seeded.chatId ? seeded.question : null,
    role: "assistant",
    parts: parts(`Answer ${status}`),
    status,
  });
  await db.insert(message).values([
    {
      id: seeded.question,
      chatId: seeded.chatId,
      role: "user",
      parts: parts("A question"),
      status: "completed",
    },
    answer(seeded.answer, "completed"),
    answer(seeded.stopped, "stopped"),
    answer(seeded.failed, "failed"),
    answer(seeded.streaming, "streaming"),
    answer(seeded.awaiting, "awaiting-approval"),
    answer(seeded.doomedAnswer, "completed", seeded.doomedChat),
  ]);
}

async function rowsFor(messageId: string) {
  return db
    .select()
    .from(messageFeedback)
    .where(eq(messageFeedback.messageId, messageId));
}

beforeAll(async () => {
  await seed();
});

afterAll(async () => {
  await deleteUsersAndCalls([alice, bob]);
  await closeDb();
});

describe("setMessageRating", () => {
  it("rates the owner's finished answer", async () => {
    expect(await setMessageRating(alice, seeded.answer, "up")).toEqual({
      state: "saved",
      value: { rating: "up", comment: null },
    });
    const [row] = await rowsFor(seeded.answer);
    expect(row).toMatchObject({
      chatId: seeded.chatId,
      userId: alice,
      rating: "up",
      comment: null,
    });
    // A stopped answer can be rated too.
    expect(await setMessageRating(alice, seeded.stopped, "down")).toEqual({
      state: "saved",
      value: { rating: "down", comment: null },
    });
  });

  it("is not found for someone else's answer, and writes nothing", async () => {
    expect(await setMessageRating(bob, seeded.failed, "up")).toBeNull();
    expect(await setMessageRating(bob, seeded.answer, "down")).toBeNull();
    expect(await setMessageRating(bob, seeded.answer, null)).toBeNull();
    const [row] = await rowsFor(seeded.answer);
    expect(row?.rating).toBe("up");
  });

  it("is not found for a user message, a missing one, or an unfinished answer", async () => {
    expect(await setMessageRating(alice, seeded.question, "up")).toBeNull();
    expect(await setMessageRating(alice, id(), "up")).toBeNull();
    expect(await setMessageRating(alice, seeded.failed, "down")).toBeNull();
    expect(await setMessageRating(alice, seeded.awaiting, "up")).toBeNull();
    expect(await rowsFor(seeded.question)).toHaveLength(0);
    expect(await rowsFor(seeded.failed)).toHaveLength(0);
  });

  it("asks to wait while the answer's row is still streaming", async () => {
    expect(await setMessageRating(alice, seeded.streaming, "up")).toEqual({
      state: "pending",
    });
    expect(await rowsFor(seeded.streaming)).toHaveLength(0);
    // Someone else gets the same answer as for a missing message.
    expect(await setMessageRating(bob, seeded.streaming, "up")).toBeNull();
  });

  it("keeps the note on the same rating and clears it on a switch", async () => {
    await setMessageFeedbackComment(alice, seeded.answer, "  Clear and short ");
    expect(await setMessageRating(alice, seeded.answer, "up")).toEqual({
      state: "saved",
      value: { rating: "up", comment: "Clear and short" },
    });
    expect(await setMessageRating(alice, seeded.answer, "down")).toEqual({
      state: "saved",
      value: { rating: "down", comment: null },
    });
    expect(await rowsFor(seeded.answer)).toHaveLength(1);
  });

  it("deletes the rating and its note when cleared", async () => {
    await setMessageFeedbackComment(alice, seeded.answer, "Missed the point");
    expect(await setMessageRating(alice, seeded.answer, null)).toEqual({
      state: "saved",
      value: null,
    });
    expect(await rowsFor(seeded.answer)).toHaveLength(0);
    // Clearing again is harmless.
    expect(await setMessageRating(alice, seeded.answer, null)).toEqual({
      state: "saved",
      value: null,
    });
  });
});

describe("setMessageFeedbackComment", () => {
  it("is not found without a rating", async () => {
    expect(
      await setMessageFeedbackComment(alice, seeded.answer, "A note"),
    ).toBeNull();
    expect(await rowsFor(seeded.answer)).toHaveLength(0);
  });

  it("trims the note, and an empty one is no note", async () => {
    await setMessageRating(alice, seeded.answer, "down");
    expect(
      await setMessageFeedbackComment(alice, seeded.answer, "  Too long \n"),
    ).toEqual({ rating: "down", comment: "Too long" });
    expect(
      await setMessageFeedbackComment(alice, seeded.answer, "   "),
    ).toEqual({ rating: "down", comment: null });
  });

  it("is not found for someone else's rating", async () => {
    expect(
      await setMessageFeedbackComment(bob, seeded.answer, "Hijacked"),
    ).toBeNull();
    const [row] = await rowsFor(seeded.answer);
    expect(row?.comment).toBeNull();
  });
});

describe("getChatFeedback", () => {
  it("returns the owner's ratings of the chat by message id", async () => {
    await setMessageFeedbackComment(alice, seeded.answer, "Wrong year");
    expect(await getChatFeedback(alice, seeded.chatId)).toEqual({
      [seeded.answer]: { rating: "down", comment: "Wrong year" },
      [seeded.stopped]: { rating: "down", comment: null },
    });
  });

  it("returns nothing to anyone else", async () => {
    expect(await getChatFeedback(bob, seeded.chatId)).toEqual({});
  });
});

describe("deleting", () => {
  it("removes a chat's ratings with the chat", async () => {
    await setMessageRating(alice, seeded.doomedAnswer, "up");
    expect(await rowsFor(seeded.doomedAnswer)).toHaveLength(1);
    await db.delete(chat).where(eq(chat.id, seeded.doomedChat));
    expect(await rowsFor(seeded.doomedAnswer)).toHaveLength(0);
  });

  it("never touches the stored message", async () => {
    const [stored] = await db
      .select()
      .from(message)
      .where(eq(message.id, seeded.answer));
    expect(stored?.parts).toEqual([{ type: "text", text: "Answer completed" }]);
    expect(stored?.metadata).toBeNull();
  });
});

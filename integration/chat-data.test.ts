import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import {
  chat,
  message,
  modelCall,
  run,
  toolCall,
  traceEvent,
} from "@/db/schema/chat";
import {
  deleteChat,
  getMessageTrace,
  getRunTrace,
  getUsageSummary,
  listChats,
  loadChat,
  markChatRead,
  renameChat,
  selectBranch,
  setChatArchived,
  setChatPinned,
} from "@/lib/ai/chat/data";
import { reconnectToChat, stopChat } from "@/lib/ai/chat/reconnect";
import { searchChats } from "@/lib/ai/chat/search";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import type { SessionUser } from "@/lib/auth/session";
import {
  BASE,
  clearRateLimits,
  deleteUsersAndCalls,
  uniqueEmail,
} from "./auth-harness";

/** The stored messages as they are (an admin's view, with usage). */
const FULL = { showUsage: true };

/*
 * The chat's data-access module and the ownership checks of the chat
 * routes, against the real database. Rows are seeded directly (no model
 * runs); every query is also made as a second user, who must see nothing
 * and change nothing.
 */

async function createUser(label: string): Promise<SessionUser> {
  const [row] = await db
    .insert(user)
    .values({
      name: `Chat ${label}`,
      email: uniqueEmail(label),
      emailVerified: true,
    })
    .returning();
  if (!row) {
    throw new Error("no user");
  }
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

const id = () => crypto.randomUUID();
// Within the last hour, so "unread" compares against a real "now".
const at = (minutes: number) => new Date(Date.now() - (60 - minutes) * 60_000);
// Usage is summarised by UTC day: fixed dates.
const DAY_14 = new Date(Date.UTC(2026, 11, 14, 9, 20));
const DAY_13 = new Date(Date.UTC(2026, 11, 13, 12));

let alice: SessionUser;
let bob: SessionUser;

/** Alice's main chat: u1 -> (a1, a2 regenerated), a2 selected. */
const main = {
  chatId: id(),
  user1: id(),
  answer1: id(),
  answer2: id(),
  run1: `wrun_test_${id()}`,
  run2: `wrun_test_${id()}`,
};
const others = { pinned: id(), archived: id(), older: id() };

async function seed() {
  alice = await createUser("alice");
  bob = await createUser("bob");
  await db.insert(chat).values([
    {
      id: main.chatId,
      userId: alice.id,
      title: "Trip planning",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(30),
      lastReadAt: at(10),
    },
    {
      id: others.pinned,
      userId: alice.id,
      title: "Pinned recipes",
      modelId: "claude-haiku-5-5",
      effort: "low",
      lastMessageAt: at(1),
      lastReadAt: at(5),
      pinnedAt: at(2),
    },
    {
      id: others.archived,
      userId: alice.id,
      title: "Old archived",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(40),
      archivedAt: at(41),
    },
    {
      id: others.older,
      userId: alice.id,
      title: "Older trip",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(3),
      activeRunId: "wrun_running",
    },
  ]);
  const parts = (text: string) => [{ type: "text", text }];
  await db.insert(message).values([
    {
      id: main.user1,
      chatId: main.chatId,
      role: "user",
      parts: parts("Plan a trip"),
      status: "completed",
      createdAt: at(20),
    },
    {
      id: main.answer1,
      chatId: main.chatId,
      parentId: main.user1,
      role: "assistant",
      parts: parts("First answer"),
      status: "completed",
      runId: main.run1,
      createdAt: at(21),
    },
    {
      id: main.answer2,
      chatId: main.chatId,
      parentId: main.user1,
      role: "assistant",
      parts: parts("Second answer"),
      status: "completed",
      runId: main.run2,
      createdAt: at(25),
    },
  ]);
  await db
    .update(chat)
    .set({ selectedLeafId: main.answer2 })
    .where(eq(chat.id, main.chatId));
  await db.insert(run).values([
    {
      id: main.run1,
      chatId: main.chatId,
      userId: alice.id,
      assistantMessageId: main.answer1,
      userMessageId: main.user1,
      trigger: "submit",
      requestedModelId: "claude-opus-5-6",
      effort: "medium",
      status: "completed",
      startedAt: at(20),
      finishedAt: at(21),
      durationMs: 60_000,
      totalTokens: 1500,
      costNanoUsd: 5_000_000,
      modelCalls: 2,
    },
    {
      id: main.run2,
      chatId: main.chatId,
      userId: alice.id,
      assistantMessageId: main.answer2,
      userMessageId: main.user1,
      trigger: "regenerate",
      requestedModelId: "claude-opus-5-6",
      effort: "medium",
      status: "completed",
      startedAt: at(24),
      finishedAt: at(25),
      durationMs: 1000,
    },
  ]);
  const call = (
    overrides: Partial<typeof modelCall.$inferInsert>,
  ): typeof modelCall.$inferInsert => ({
    runId: main.run1,
    userId: alice.id,
    callKey: id(),
    stepId: "step_1",
    attempt: 1,
    requestedModelId: "claude-opus-5-6",
    servedModelId: "claude-opus-5-6",
    inputTokens: 1000,
    inputNoCacheTokens: 100,
    cacheReadTokens: 800,
    cacheWriteTokens: 100,
    outputTokens: 200,
    reasoningTokens: 50,
    totalTokens: 1200,
    costNanoUsd: 4_000_000,
    startedAt: at(20),
    finishedAt: at(20),
    createdAt: DAY_14,
    ...overrides,
  });
  await db.insert(modelCall).values([
    call({ kept: true, stepNumber: 0, providerRequestId: "req_1" }),
    call({
      // A re-run's discarded call, then a title call, on another day.
      callKey: id(),
      kept: false,
      attempt: 2,
      servedModelId: "claude-sonnet-5-6",
      costNanoUsd: null,
      unpricedReason: "unknown-model",
      startedAt: at(19),
      createdAt: DAY_13,
    }),
    call({
      callKey: id(),
      purpose: "title",
      servedModelId: "claude-haiku-5-5",
      kept: false,
      totalTokens: 70,
      costNanoUsd: 1000,
    }),
  ]);
  await db.insert(toolCall).values({
    runId: main.run1,
    messageId: main.answer1,
    userId: alice.id,
    toolCallId: "toolu_1",
    toolName: "getCurrentTime",
    input: { timeZone: "UTC" },
    output: { iso: "x" },
    status: "succeeded",
    attempts: 1,
    durationMs: 12,
    startedAt: at(20),
  });
  await db.insert(traceEvent).values({
    runId: main.run1,
    type: "runEnd",
    occurredAt: at(21),
    dedupeKey: id(),
    data: {},
    bytes: 0,
  });
}

beforeAll(async () => {
  await clearRateLimits();
  await seed();
});

afterAll(async () => {
  await deleteUsersAndCalls([alice.id, bob.id]);
  await closeDb();
});

describe("listChats", () => {
  it("lists pinned first, then newest, without archived chats", async () => {
    const { items, nextCursor } = await listChats(alice.id);
    expect(items.map((item) => item.id)).toEqual([
      others.pinned,
      main.chatId,
      others.older,
    ]);
    expect(nextCursor).toBeNull();
    expect(items[0]).toMatchObject({ pinned: true, unread: false });
    expect(items[1]).toMatchObject({ unread: true, running: false });
    expect(items[2]).toMatchObject({ running: true, unread: false });
  });

  it("pages with a cursor", async () => {
    const first = await listChats(alice.id, { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual([
      others.pinned,
      main.chatId,
    ]);
    const second = await listChats(alice.id, {
      limit: 2,
      cursor: first.nextCursor ?? "",
    });
    expect(second.items.map((item) => item.id)).toEqual([others.older]);
    expect(second.nextCursor).toBeNull();
  });

  it("lists archived chats on request", async () => {
    const archived = await listChats(alice.id, { archived: true });
    expect(archived.items.map((item) => item.id)).toEqual([others.archived]);
  });

  it("shows nothing of another user's", async () => {
    expect((await listChats(bob.id)).items).toEqual([]);
    expect((await listChats(bob.id, { archived: true })).items).toEqual([]);
  });
});

describe("searchChats", () => {
  it("indexes the longest message allowed, even all different words", async () => {
    // Postgres refuses a search vector over 1 MB, and the message with it:
    // the worst case is short, distinct words in a three-byte script.
    let text = "";
    for (let n = 0x10000; text.length < MAX_MESSAGE_CHARS; n++) {
      const word = [...n.toString(16)]
        .map((digit) => "কখগঘঙচছজঝঞটঠডঢণত"[Number.parseInt(digit, 16)])
        .join("");
      text += `${word} `;
    }
    const chatId = crypto.randomUUID();
    await db.insert(chat).values({
      id: chatId,
      userId: alice.id,
      modelId: "m",
      effort: "medium",
    });
    await db.insert(message).values({
      id: crypto.randomUUID(),
      chatId,
      role: "user",
      parts: [{ type: "text", text: text.slice(0, MAX_MESSAGE_CHARS) }],
      status: "completed",
    });
    await db.delete(chat).where(eq(chat.id, chatId));
  });

  /** A chat of its own: root -> (onBranch selected, offBranch newer). */
  const search = {
    chatId: id(),
    root: id(),
    onBranch: id(),
    offBranch: id(),
    hidden: id(),
  };

  beforeAll(async () => {
    await db.insert(chat).values({
      id: search.chatId,
      userId: alice.id,
      title: "Comparing databases",
      modelId: "claude-opus-5-6",
      effort: "medium",
      lastMessageAt: at(35),
    });
    await db.insert(message).values([
      {
        id: search.root,
        chatId: search.chatId,
        role: "user",
        parts: [
          { type: "text", text: "Which database for the zebrafish app?" },
        ],
        status: "completed",
        createdAt: at(31),
      },
      {
        id: search.onBranch,
        chatId: search.chatId,
        parentId: search.root,
        role: "assistant",
        parts: [
          { type: "reasoning", text: "thinking about quokkas" },
          {
            type: "text",
            text: "## Postgres\n\nIt has **full-text search** built in, and the migrations stay simple.",
          },
        ],
        status: "completed",
        createdAt: at(32),
      },
      {
        id: search.offBranch,
        chatId: search.chatId,
        parentId: search.root,
        role: "assistant",
        parts: [{ type: "text", text: "Postgres with trigram indexes." }],
        status: "completed",
        createdAt: at(33),
      },
      {
        id: search.hidden,
        chatId: search.chatId,
        parentId: search.onBranch,
        role: "assistant",
        parts: [
          {
            type: "tool-sendNote",
            toolCallId: "toolu_search",
            state: "output-available",
            input: { text: "wombat" },
            output: { sent: "wombat" },
          },
        ],
        status: "completed",
        createdAt: at(34),
      },
    ]);
    await db
      .update(chat)
      .set({ selectedLeafId: search.onBranch })
      .where(eq(chat.id, search.chatId));
  });

  it("finds words in messages, by prefix, with a snippet", async () => {
    const results = await searchChats(alice.id, "MIGRAT postgres");
    expect(results.map((result) => result.id)).toEqual([search.chatId]);
    const match = results[0]?.match;
    expect(match).toMatchObject({
      messageId: search.onBranch,
      role: "assistant",
    });
    expect(match?.snippet.segments.filter((s) => s.hit)).toEqual([
      { text: "Postgres", hit: true },
      { text: "migrations", hit: true },
    ]);
    // Markdown markers are gone; the snippet is the whole text here.
    const text = match?.snippet.segments.map((s) => s.text).join("");
    expect(text).toBe(
      "Postgres It has full-text search built in, and the migrations stay simple",
    );
    expect(match?.snippet).toMatchObject({ cutStart: false, cutEnd: false });
  });

  it("points at the branch on screen before a newer match elsewhere", async () => {
    const [result] = await searchChats(alice.id, "postgres");
    expect(result?.match?.messageId).toBe(search.onBranch);
    const [trigram] = await searchChats(alice.id, "trigram");
    expect(trigram?.match?.messageId).toBe(search.offBranch);
  });

  it("finds the user's own words", async () => {
    const [result] = await searchChats(alice.id, "zebrafish");
    expect(result?.match).toMatchObject({
      messageId: search.root,
      role: "user",
    });
  });

  it("never searches reasoning or tool input and output", async () => {
    expect(await searchChats(alice.id, "quokkas")).toEqual([]);
    expect(await searchChats(alice.id, "wombat")).toEqual([]);
  });

  it("still matches titles by substring, without a message match", async () => {
    const trips = await searchChats(alice.id, "TRIP");
    expect(trips.map((item) => item.title)).toEqual([
      "Trip planning",
      "Older trip",
    ]);
    // "Older trip" has no messages: the title alone matched.
    expect(trips[1]?.match).toBeNull();
    expect((await searchChats(alice.id, "rip plan"))[0]?.id).toBe(main.chatId);
    expect(await searchChats(alice.id, "%")).toEqual([]);
    expect(await searchChats(alice.id, "   ")).toEqual([]);
  });

  it("lists archived matches after the active ones", async () => {
    const results = await searchChats(alice.id, "a");
    const archived = results.findIndex((item) => item.archived);
    expect(archived).toBeGreaterThan(-1);
    expect(results.slice(archived).every((item) => item.archived)).toBe(true);
  });

  it("treats tsquery syntax as text", async () => {
    for (const query of ["postgres & !", "'", "\\", ":*", "a | b", "(x"]) {
      await expect(searchChats(alice.id, query)).resolves.toBeInstanceOf(Array);
    }
  });

  it("shows nothing of another user's", async () => {
    expect(await searchChats(bob.id, "postgres")).toEqual([]);
    expect(await searchChats(bob.id, "trip")).toEqual([]);
  });
});

describe("loadChat", () => {
  it("loads the selected branch with sibling positions", async () => {
    const loaded = await loadChat(alice.id, main.chatId, FULL);
    expect(loaded?.uiMessages.map((entry) => entry.id)).toEqual([
      main.user1,
      main.answer2,
    ]);
    expect(loaded?.messages[1]).toMatchObject({
      parentId: main.user1,
      status: "completed",
      siblingIds: [main.answer1, main.answer2],
      siblingIndex: 1,
      siblingCount: 2,
    });
    expect(loaded?.activeRunId).toBeNull();
  });

  it("dates a message by its metadata, else by its row", async () => {
    const [question, answer] = (await loadChat(alice.id, main.chatId, FULL))
      ?.messages ?? [undefined, undefined];
    expect(question?.message.metadata?.sentAt).toBe(
      question?.createdAt.getTime(),
    );
    const sentAt = 1_766_000_000_000;
    const [before] = await db
      .select({ metadata: message.metadata })
      .from(message)
      .where(eq(message.id, main.answer2));
    await db
      .update(message)
      .set({ metadata: { ...before?.metadata, sentAt } })
      .where(eq(message.id, main.answer2));
    const again = await loadChat(alice.id, main.chatId, FULL);
    expect(again?.messages[1]?.message.metadata?.sentAt).toBe(sentAt);
    expect(answer?.message.id).toBe(main.answer2);
    await db
      .update(message)
      .set({ metadata: before?.metadata })
      .where(eq(message.id, main.answer2));
  });

  it("shows what the user moved on from as over, never as waiting", async () => {
    const chatId = id();
    const leaf = id();
    await db.insert(chat).values({
      id: chatId,
      userId: alice.id,
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    const stored = [
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "call-1",
        state: "approval-requested",
        input: { subject: "s", body: "b" },
        approval: { id: "ap-1" },
      },
      {
        type: "tool-askUser",
        toolCallId: "call-2",
        state: "input-available",
        input: { questions: [] },
      },
    ];
    await db.insert(message).values({
      id: leaf,
      chatId,
      role: "assistant",
      parts: stored,
      status: "awaiting-approval",
      metadata: { status: "awaiting-approval" },
    });
    await db
      .update(chat)
      .set({ selectedLeafId: leaf })
      .where(eq(chat.id, chatId));
    const shown = async () =>
      (await loadChat(alice.id, chatId, FULL))?.uiMessages.at(-1)?.parts;
    expect(await shown()).toEqual(stored);

    // What `recordTurn` does when a new message comes instead of an answer.
    await db
      .update(message)
      .set({ status: "completed" })
      .where(eq(message.id, leaf));
    expect(await shown()).toMatchObject([
      { state: "output-denied", approval: { id: "ap-1", approved: false } },
      { state: "output-available", output: { status: "dismissed" } },
    ]);
    const [row] = await db
      .select({ parts: message.parts })
      .from(message)
      .where(eq(message.id, leaf));
    expect(row?.parts).toEqual(stored);
    await db.delete(chat).where(eq(chat.id, chatId));
  });

  it("is null for another user's chat and for garbage ids", async () => {
    expect(await loadChat(bob.id, main.chatId, FULL)).toBeNull();
    expect(await loadChat(alice.id, "not-a-uuid", FULL)).toBeNull();
    expect(await loadChat(alice.id, id(), FULL)).toBeNull();
  });
});

describe("changes", () => {
  it("lets only the owner rename, pin, archive, mark read or switch branch", async () => {
    expect(await renameChat(bob.id, main.chatId, "Hacked")).toBe(false);
    expect(await setChatPinned(bob.id, main.chatId, true)).toBe(false);
    expect(await setChatArchived(bob.id, main.chatId, true)).toBe(false);
    expect(await markChatRead(bob.id, main.chatId)).toBe(false);
    expect(await selectBranch(bob.id, main.chatId, main.answer1)).toBe(false);
    const [row] = await db.select().from(chat).where(eq(chat.id, main.chatId));
    expect(row).toMatchObject({
      title: "Trip planning",
      pinnedAt: null,
      archivedAt: null,
      selectedLeafId: main.answer2,
    });

    expect(await renameChat(alice.id, main.chatId, "  Lisbon \n trip ")).toBe(
      true,
    );
    expect(await markChatRead(alice.id, main.chatId)).toBe(true);
    const list = await listChats(alice.id);
    expect(list.items.find((item) => item.id === main.chatId)).toMatchObject({
      title: "Lisbon trip",
      unread: false,
    });
  });

  it("switches branches to the newest leaf under a sibling", async () => {
    expect(await selectBranch(alice.id, main.chatId, main.answer1)).toBe(true);
    const loaded = await loadChat(alice.id, main.chatId, FULL);
    expect(loaded?.uiMessages.at(-1)?.id).toBe(main.answer1);
    expect(loaded?.messages.at(-1)?.siblingIndex).toBe(0);
    // A message of another chat is not a branch of this one.
    expect(await selectBranch(alice.id, main.chatId, id())).toBe(false);
  });
});

describe("run inspector", () => {
  it("shapes a run as RunData", async () => {
    const trace = await getRunTrace(alice.id, main.run1, "en");
    expect(trace?.requestedModel).toBeUndefined();
    expect(trace).toMatchObject({
      model: "claude-opus-5-6",
      durationMs: 60_000,
      totalTokens: 1500,
      cost: 0.005,
      currency: "USD",
    });
    expect(trace?.steps.map((step) => [step.type, step.status])).toEqual(
      expect.arrayContaining([
        ["model", "success"],
        ["model", "retried"],
        ["model", "success"],
        ["tool", "success"],
      ]),
    );
    const kept = trace?.steps.find(
      (step) =>
        step.type === "model" && step.status === "success" && step.requestId,
    );
    expect(kept).toMatchObject({
      model: "claude-opus-5-6",
      inputTokens: 100,
      cacheReadTokens: 800,
      cacheWriteTokens: 100,
      outputTokens: 200,
      reasoningTokens: 50,
      cost: 0.004,
      requestId: "req_1",
    });
  });

  it("merges the runs of one message, and hides another user's", async () => {
    expect(
      (await getMessageTrace(alice.id, main.answer1, "en"))?.steps.length,
    ).toBe(4);
    expect(await getRunTrace(bob.id, main.run1, "en")).toBeNull();
    expect(await getMessageTrace(bob.id, main.answer1, "en")).toBeNull();
  });
});

describe("usage summary", () => {
  it("sums billed calls by day and by model", async () => {
    const summary = await getUsageSummary(
      { userId: alice.id },
      {
        from: new Date(Date.UTC(2026, 11, 13)),
        to: new Date(Date.UTC(2026, 11, 15)),
      },
    );
    expect(summary.totals).toMatchObject({
      modelCalls: 3,
      unpricedCalls: 1,
      costNanoUsd: 4_001_000,
      cost: 0.004001,
      outputTokens: 600,
      cacheReadTokens: 2400,
    });
    expect(summary.byDay.map((day) => [day.day, day.modelCalls])).toEqual([
      ["2026-12-13", 1],
      ["2026-12-14", 2],
    ]);
    expect(summary.byModel.map((model) => model.model)).toEqual([
      "claude-opus-5-6",
      "claude-haiku-5-5",
      "claude-sonnet-5-6",
    ]);
    const empty = await getUsageSummary(
      { userId: bob.id },
      {
        from: new Date(Date.UTC(2026, 11, 13)),
        to: new Date(Date.UTC(2026, 11, 15)),
      },
    );
    expect(empty.totals.modelCalls).toBe(0);
  });
});

describe("routes refuse another user's chat like a missing one", () => {
  const body = (chatId: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ id: chatId, trigger: "submit-message", ...extra });
  const post = (payload: string) =>
    new Request(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: payload,
    });

  async function sameAs(response: Response, reference: Response) {
    expect(response.status).toBe(reference.status);
    expect(await response.json()).toEqual(await reference.json());
  }

  it("reconnect and stop", async () => {
    const get = (path: string) => new Request(`${BASE}${path}`);
    await sameAs(
      await reconnectToChat(get(`/api/chat/${main.chatId}/stream`), bob, {
        chatId: main.chatId,
      }),
      await reconnectToChat(get(`/api/chat/${id()}/stream`), bob, {
        chatId: id(),
      }),
    );
    const viaRun = await reconnectToChat(get("/x"), bob, {
      chatId: main.chatId,
      runId: main.run1,
    });
    expect(viaRun.status).toBe(404);
    await sameAs(await stopChat(bob, main.chatId), await stopChat(bob, id()));
  });

  it("a run id of another chat is not accepted under one's own chat", async () => {
    const bobChat = id();
    await db.insert(chat).values({
      id: bobChat,
      userId: bob.id,
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    const response = await reconnectToChat(new Request(`${BASE}/x`), bob, {
      chatId: bobChat,
      runId: main.run1,
    });
    expect(response.status).toBe(404);
    // Nothing running: 204.
    const idle = await reconnectToChat(new Request(`${BASE}/x`), bob, {
      chatId: bobChat,
    });
    expect(idle.status).toBe(204);
  });

  it("new turns, regenerates and approvals", async () => {
    const userMessage = {
      id: id(),
      role: "user",
      parts: [{ type: "text", text: "Hi" }],
    };
    const response = await startChatTurn(
      post(body(main.chatId, { message: userMessage })),
      bob,
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "not-found", kind: "generic" },
    });
    const regenerate = await startChatTurn(
      post(
        JSON.stringify({
          id: main.chatId,
          trigger: "regenerate-message",
          messageId: main.answer2,
        }),
      ),
      bob,
    );
    expect(regenerate.status).toBe(404);
    const approval = await startChatTurn(
      post(
        body(main.chatId, {
          message: { id: main.answer2, role: "assistant", parts: [] },
        }),
      ),
      bob,
    );
    expect(approval.status).toBe(404);
    // Nothing was added to Alice's chat.
    const rows = await db
      .select({ id: message.id })
      .from(message)
      .where(eq(message.chatId, main.chatId));
    expect(rows).toHaveLength(3);
  });

  it("validates before anything else", async () => {
    const tooBig = await startChatTurn(
      post("x".repeat(2 * 1024 * 1024 + 1)),
      alice,
    );
    expect(tooBig.status).toBe(413);
    const badModel = await startChatTurn(
      post(
        body(id(), {
          model: "gpt-9",
          message: {
            id: id(),
            role: "user",
            parts: [{ type: "text", text: "Hi" }],
          },
        }),
      ),
      alice,
    );
    expect(badModel.status).toBe(400);
    const foreignFile = await startChatTurn(
      post(
        body(id(), {
          message: {
            id: id(),
            role: "user",
            parts: [
              {
                type: "file",
                mediaType: "image/png",
                url: `/api/attachments/${id()}`,
              },
            ],
          },
        }),
      ),
      alice,
    );
    expect(foreignFile.status).toBe(400);
    expect(await foreignFile.json()).toMatchObject({
      error: { code: "attachment-unavailable" },
    });
  });
});

describe("deleteChat", () => {
  it("only deletes the owner's chat, and cascades through everything", async () => {
    expect(await deleteChat(bob.id, main.chatId)).toBe(false);
    expect(await loadChat(alice.id, main.chatId, FULL)).not.toBeNull();

    expect(await deleteChat(alice.id, main.chatId)).toBe(true);
    for (const table of [message, run] as const) {
      const rows = await db
        .select()
        .from(table)
        .where(eq(table.chatId, main.chatId));
      expect(rows).toEqual([]);
    }
    const calls = await db
      .select()
      .from(modelCall)
      .where(eq(modelCall.runId, main.run1));
    expect(calls).toEqual([]);
    const tools = await db
      .select()
      .from(toolCall)
      .where(eq(toolCall.runId, main.run1));
    expect(tools).toEqual([]);
    const events = await db
      .select()
      .from(traceEvent)
      .where(eq(traceEvent.runId, main.run1));
    expect(events).toEqual([]);
  });
});

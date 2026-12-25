import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HookConflictError } from "workflow/errors";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run, turnStart } from "@/db/schema/chat";
import { startCompaction } from "@/lib/ai/chat/compact-now";
import {
  compactionRecorded,
  endCompaction,
} from "@/lib/ai/chat/compact-now-store";
import {
  latestCompaction,
  saveCompaction,
} from "@/lib/ai/chat/compaction-store";
import { loadChat } from "@/lib/ai/chat/data";
import { toModelHistory } from "@/lib/ai/chat/history";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import type {
  ChatMessageMetadata,
  ChatMessageUsage,
} from "@/lib/ai/chat/types";
import { MAX_CONCURRENT_RUNS_PER_USER } from "@/lib/ai/limits";
import type { SessionUser } from "@/lib/auth/session";
import { BASE, deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

// No workflow runs here: `start` is what each test makes of it.
const workflow = vi.hoisted(() => ({
  start: vi.fn(),
  resumeHook: vi.fn(async () => undefined),
}));
vi.mock("workflow/api", async (original) => ({
  ...(await original<object>()),
  ...workflow,
  getRun: () => ({ status: Promise.resolve("completed") }),
}));
beforeEach(() => {
  workflow.start.mockReset();
  workflow.resumeHook.mockClear();
});

/*
 * "Compact now" against the real database: when it is refused (nothing is
 * written then), and what the end of its run leaves behind. The user's
 * concurrency slots are kept full, so a request that passes every check is
 * refused by the last one (`concurrency-limit`) and starts no run. The run
 * itself is covered in a browser (`e2e/compaction.spec.ts`).
 */

const MODEL = "claude-opus-5-6";
const id = () => crypto.randomUUID();
const users: string[] = [];

afterAll(async () => {
  await deleteUsersAndCalls(users);
  await closeDb();
});

async function seedUser(
  label: string,
  { slotsTaken = true } = {},
): Promise<SessionUser> {
  const email = uniqueEmail(label);
  const [row] = await db
    .insert(user)
    .values({ name: label, email, emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  users.push(row.id);
  for (let i = 0; slotsTaken && i < MAX_CONCURRENT_RUNS_PER_USER; i++) {
    await db.insert(turnStart).values({ userId: row.id });
  }
  return {
    id: row.id,
    name: label,
    email,
    image: null,
    emailVerified: true,
    twoFactorEnabled: false,
    createdAt: new Date(),
    isAdmin: false,
    adminNeedsTwoFactor: false,
  };
}

const usage = (contextTokens: number): ChatMessageUsage => ({
  model: MODEL,
  inputTokens: 100,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 50,
  reasoningTokens: 0,
  totalTokens: 150,
  cost: 0,
  currency: "USD",
  costNanoUsd: 1000,
  creditMicros: 700,
  durationMs: 4000,
  modelCalls: 1,
  toolCalls: 0,
  contextTokens,
});

type Status = NonNullable<ChatMessageMetadata["status"]>;

async function seedChat(
  userId: string,
  {
    status = "completed",
    contextTokens = 200_000,
  }: { status?: Status; contextTokens?: number } = {},
) {
  const ids = { chatId: id(), question: id(), answer: id() };
  await db
    .insert(chat)
    .values({ id: ids.chatId, userId, modelId: MODEL, effort: "medium" });
  await db.insert(message).values([
    {
      id: ids.question,
      chatId: ids.chatId,
      role: "user",
      parts: [{ type: "text", text: "Plan Kyoto" }],
      status: "completed",
    },
    {
      id: ids.answer,
      chatId: ids.chatId,
      parentId: ids.question,
      role: "assistant",
      parts: [{ type: "text", text: "Sure." }],
      metadata: {
        status,
        requestedModel: MODEL,
        usage: usage(contextTokens),
      } satisfies ChatMessageMetadata as Record<string, unknown>,
      status,
    },
  ]);
  await db
    .update(chat)
    .set({ selectedLeafId: ids.answer })
    .where(eq(chat.id, ids.chatId));
  return ids;
}

async function ask(who: SessionUser, chatId: string, messageId: string) {
  const response = await startCompaction(
    new Request(`${BASE}/api/chat/${chatId}/compact`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId }),
    }),
    who,
    chatId,
  );
  const body = (await response.json()) as { error?: { code: string } };
  return `${response.status} ${body.error?.code}`;
}

const REFUSED = "400 invalid-request";
const PASSED = "429 concurrency-limit";

describe("startCompaction", () => {
  it("takes a long chat at its latest finished answer only", async () => {
    const alice = await seedUser("compact-ok");
    const long = await seedChat(alice.id);
    expect(await ask(alice, long.chatId, long.answer)).toBe(PASSED);
    // The chat moved on since this copy, or it is not an answer.
    expect(await ask(alice, long.chatId, long.question)).toBe(REFUSED);
    expect(await ask(alice, long.chatId, "nonsense")).toBe(REFUSED);

    const stopped = await seedChat(alice.id, { status: "stopped" });
    expect(await ask(alice, stopped.chatId, stopped.answer)).toBe(PASSED);
    const short = await seedChat(alice.id, { contextTokens: 2000 });
    expect(await ask(alice, short.chatId, short.answer)).toBe(REFUSED);
    for (const status of [
      "awaiting-approval",
      "awaiting-input",
      "failed",
      "streaming",
    ] as const) {
      const waiting = await seedChat(alice.id, { status });
      expect(await ask(alice, waiting.chatId, waiting.answer)).toBe(REFUSED);
    }
    const runs = await db.select().from(run).where(eq(run.userId, alice.id));
    expect(runs).toHaveLength(0);
  });

  it("answers for someone else's chat as for a missing one", async () => {
    const owner = await seedUser("compact-owner");
    const other = await seedUser("compact-other");
    const theirs = await seedChat(owner.id);
    expect(await ask(other, theirs.chatId, theirs.answer)).toBe(
      "404 not-found",
    );
    expect(await ask(other, id(), id())).toBe("404 not-found");
    expect(await ask(other, "nonsense", id())).toBe("404 not-found");
  });

  it("is refused without credits, like a turn", async () => {
    const broke = await seedUser("compact-broke");
    const { chatId, answer } = await seedChat(broke.id);
    await db.insert(modelCall).values({
      userId: broke.id,
      callKey: id(),
      stepId: "s",
      attempt: 1,
      requestedModelId: MODEL,
      servedModelId: MODEL,
      creditMicros: 1_000_000_000_000,
      startedAt: new Date(),
    });
    expect(await ask(broke, chatId, answer)).toBe("402 out-of-credits");
  });
});

describe("two runs asked for at once", () => {
  const conflict = () => new HookConflictError("chat:x", "wrun_other");

  /** What the other run leaves behind: the summary, made at the answer. */
  const summarize = (chatId: string, answer: string) =>
    saveCompaction({
      chatId,
      runId: "wrun_other",
      modelId: MODEL,
      block: { messageId: answer, summary: "Kyoto.", signature: "s==" },
      atAnswer: true,
    });

  it("a turn that waited for a summary starts from it", async () => {
    const alice = await seedUser("compact-race", { slotsTaken: false });
    const { chatId, answer } = await seedChat(alice.id);
    workflow.start
      .mockImplementationOnce(async () => {
        await summarize(chatId, answer);
        throw conflict();
      })
      .mockRejectedValueOnce(new Error("seen enough"));
    const request = new Request(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: chatId,
        trigger: "submit-message",
        message: {
          id: id(),
          role: "user",
          parts: [{ type: "text", text: "And Nara?" }],
        },
      }),
    });
    await expect(startChatTurn(request, alice)).rejects.toThrow("seen enough");
    const sent = workflow.start.mock.calls.map(
      ([, [input]]) => input.messages as { role: string; content: unknown }[],
    );
    expect(sent.map((messages) => messages.map(({ role }) => role))).toEqual([
      ["user", "assistant", "user"],
      ["assistant", "user"],
    ]);
    expect(JSON.stringify(sent[1])).toContain("Kyoto.");
    expect(JSON.stringify(sent[1])).not.toContain("Plan Kyoto");
  });

  it("a second summary of the same answer is refused", async () => {
    const alice = await seedUser("compact-twice", { slotsTaken: false });
    const { chatId, answer } = await seedChat(alice.id);
    workflow.start.mockImplementationOnce(async () => {
      await summarize(chatId, answer);
      throw conflict();
    });
    expect(await ask(alice, chatId, answer)).toBe(REFUSED);
    expect(workflow.start).toHaveBeenCalledTimes(1);
  });

  it("a chat that moved on as the run started stops it, without a trace", async () => {
    const alice = await seedUser("compact-moved", { slotsTaken: false });
    const { chatId, question, answer } = await seedChat(alice.id);
    const runId = `wrun_test_${id()}`;
    workflow.start.mockImplementationOnce(async () => {
      await db
        .update(chat)
        .set({ selectedLeafId: question })
        .where(eq(chat.id, chatId));
      return { runId };
    });
    expect(await ask(alice, chatId, answer)).toBe(REFUSED);
    expect(workflow.resumeHook).toHaveBeenCalledTimes(1);
    for (const table of [run, turnStart]) {
      const rows = await db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.userId, alice.id));
      expect(rows).toHaveLength(0);
    }
    // The stopped run has no row to wait for: it ends at once.
    const started = Date.now();
    const end = await endCompaction({
      runId,
      chatId,
      messageId: answer,
      features: { connections: false, memory: true, servers: false },
      stopped: true,
    });
    expect(end).toBeNull();
    expect(await compactionRecorded(runId, AbortSignal.abort())).toBe(false);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("records the run with the answer's cost so far", async () => {
    const alice = await seedUser("compact-record", { slotsTaken: false });
    const { chatId, answer } = await seedChat(alice.id);
    const runId = `wrun_test_${id()}`;
    workflow.start.mockResolvedValueOnce({ runId });
    expect(await ask(alice, chatId, answer)).toBe("202 undefined");
    const [row] = await db.select().from(run).where(eq(run.id, runId));
    expect(row).toMatchObject({
      trigger: "compact",
      status: "running",
      assistantMessageId: answer,
      creditExempt: false,
      messageUsageBase: { creditMicros: 700, modelCalls: 1 },
    });
    const [active] = await db.select().from(chat).where(eq(chat.id, chatId));
    expect(active).toMatchObject({ activeRunId: runId, activeMessageId: null });
  });
});

describe("the end of a run", () => {
  async function seedRun(userId: string, status: "completed" | "started") {
    const ids = await seedChat(userId);
    const runId = `wrun_test_${id()}`;
    await db.insert(run).values({
      id: runId,
      chatId: ids.chatId,
      userId,
      assistantMessageId: ids.answer,
      trigger: "compact",
      requestedModelId: MODEL,
      effort: "medium",
      messageUsageBase: {
        inputNoCacheTokens: 100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 50,
        reasoningTokens: 0,
        costNanoUsd: 1000,
        creditMicros: 700,
        modelCalls: 1,
        toolCalls: 0,
        durationMs: 4000,
      },
    });
    await db
      .update(chat)
      .set({ activeRunId: runId })
      .where(eq(chat.id, ids.chatId));
    await db.insert(modelCall).values({
      runId,
      userId,
      callKey: id(),
      stepId: "s",
      attempt: 1,
      purpose: "compaction",
      status,
      requestedModelId: MODEL,
      servedModelId: MODEL,
      inputNoCacheTokens: 9,
      costNanoUsd: 500,
      creditMicros: 300,
      startedAt: new Date(),
    });
    const end = (stopped: boolean) =>
      endCompaction({
        runId,
        chatId: ids.chatId,
        messageId: ids.answer,
        features: { connections: false, memory: true, servers: false },
        stopped,
      });
    return { ...ids, runId, end };
  }

  const load = async (userId: string, chatId: string, showUsage = true) => {
    const loaded = await loadChat(userId, chatId, { showUsage });
    if (!loaded) {
      throw new Error("no chat");
    }
    return loaded;
  };

  it("adds the cost once, shrinks the context and frees the chat", async () => {
    const alice = await seedUser("compact-end");
    const seeded = await seedRun(alice.id, "completed");
    await saveCompaction({
      chatId: seeded.chatId,
      runId: seeded.runId,
      modelId: MODEL,
      block: { messageId: seeded.answer, summary: "Kyoto.", signature: "s==" },
      atAnswer: true,
    });
    const first = await seeded.end(false);
    // The step may run again: the same figures.
    expect(await seeded.end(false)).toEqual(first);
    expect(first).toMatchObject({ status: "completed", compaction: "done" });

    const loaded = await load(alice.id, seeded.chatId);
    expect(loaded.activeRunId).toBeNull();
    const metadata = loaded.uiMessages.at(-1)?.metadata;
    expect(metadata).toMatchObject({
      status: "completed",
      compactedAfter: true,
      usage: { creditMicros: 1000, modelCalls: 2, durationMs: 4000 },
    });
    const left =
      (metadata?.usage as ChatMessageUsage | undefined)?.contextTokens ?? 0;
    expect(left).toBeGreaterThan(500);
    expect(left).toBeLessThan(30_000);

    // What the next message sends: the summary and itself.
    const history = [
      ...loaded.uiMessages,
      {
        id: id(),
        role: "user" as const,
        parts: [{ type: "text" as const, text: "And Nara?" }],
      },
    ];
    const compaction = await latestCompaction(seeded.chatId, history);
    const sent = await toModelHistory(history, { compaction });
    expect(sent.map((entry) => entry.role)).toEqual(["assistant", "user"]);
    // Not offered again.
    expect(await ask(alice, seeded.chatId, seeded.answer)).toBe(REFUSED);
  });

  it("charges a stopped one and leaves the answer as it was", async () => {
    const alice = await seedUser("compact-stop");
    const seeded = await seedRun(alice.id, "started");
    expect(await seeded.end(true)).toMatchObject({
      status: "stopped",
      compaction: "skipped",
    });
    const { uiMessages } = await load(alice.id, seeded.chatId);
    const metadata = uiMessages.at(-1)?.metadata;
    expect(metadata?.compactedAfter).toBeUndefined();
    expect(metadata?.usage).toMatchObject({
      creditMicros: 1000,
      interruptedCalls: 1,
      contextTokens: 200_000,
    });
    expect(await ask(alice, seeded.chatId, seeded.answer)).toBe(PASSED);
  });

  it("says so when no summary came back", async () => {
    const alice = await seedUser("compact-fail");
    const seeded = await seedRun(alice.id, "completed");
    expect(await seeded.end(false)).toMatchObject({ status: "failed" });
    const [row] = await db.select().from(run).where(eq(run.id, seeded.runId));
    expect(row).toMatchObject({ status: "failed", error: { kind: "generic" } });
  });
});

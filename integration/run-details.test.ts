import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import {
  chat,
  message,
  modelCall,
  run,
  toolCall,
  toolCharge,
} from "@/db/schema/chat";
import { transcription } from "@/db/schema/transcription";
import {
  getChatRunDetails,
  getChatToolPayload,
} from "@/lib/ai/chat/run-details";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * What the run inspector shows of a whole chat (`run-details.ts`), against
 * the real database: every turn and version, calls that never ran included,
 * and nothing of anyone else's. Rows are seeded directly.
 */

const id = () => crypto.randomUUID();
const START = Date.UTC(2026, 11, 20, 9);
/** `seconds` into the chat. */
const at = (seconds: number) => new Date(START + seconds * 1000);

const ids = {
  chat: id(),
  user1: id(),
  answer1: id(),
  answer1b: id(),
  user2: id(),
  answer2: id(),
  runs: {
    first: `wrun_test_${id()}`,
    again: `wrun_test_${id()}`,
    asked: `wrun_test_${id()}`,
    approved: `wrun_test_${id()}`,
    compact: `wrun_test_${id()}`,
  },
};
let alice = "";
let bob = "";

async function createUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  return row?.id ?? "";
}

async function seedMessages() {
  await db.insert(chat).values({
    id: ids.chat,
    userId: alice,
    title: "Tickets",
    modelId: "claude-opus-5-6",
    effort: "medium",
  });
  const base = { chatId: ids.chat, status: "completed" as const };
  const words = (text: string) => ({ type: "text", text });
  await db.insert(message).values([
    {
      ...base,
      id: ids.user1,
      role: "user",
      parts: [
        { type: "data-memory", data: { text: "- [abc123] Secret fact" } },
        words("Look this up"),
      ],
    },
    {
      ...base,
      id: ids.answer1,
      parentId: ids.user1,
      role: "assistant",
      parts: [
        { type: "step-start" },
        { type: "tool-readWebPage", toolCallId: "toolu_invalid" },
        { type: "step-start" },
        { type: "tool-searchWeb", toolCallId: "toolu_search" },
        { type: "step-start" },
        {
          type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
          toolCallId: "toolu_apps",
          state: "approval-requested",
          approval: { id: "ap" },
        },
        {
          type: "tool-askUser",
          toolCallId: "toolu_ask",
          state: "input-available",
          input: { questions: ["Which one?"] },
        },
      ],
    },
    {
      ...base,
      id: ids.answer1b,
      parentId: ids.user1,
      role: "assistant",
      parts: [words("Another version")],
    },
    {
      ...base,
      id: ids.user2,
      parentId: ids.answer1b,
      role: "user",
      parts: [words("File a ticket")],
    },
    {
      ...base,
      id: ids.answer2,
      parentId: ids.user2,
      role: "assistant",
      parts: [
        { type: "step-start" },
        { type: "tool-callServerTool", toolCallId: "toolu_ticket" },
        {
          type: "tool-sendNoteToSelf",
          toolCallId: "toolu_declined",
          approval: { id: "ap", approved: false },
        },
        // As a continuation is stored.
        { type: "step-start" },
        { type: "step-start" },
        words("Filed"),
      ],
    },
  ]);
}

async function seedRuns() {
  const base = {
    chatId: ids.chat,
    userId: alice,
    requestedModelId: "claude-opus-5-6",
    effort: "high",
    status: "completed" as const,
  };
  await db.insert(run).values([
    {
      ...base,
      id: ids.runs.first,
      assistantMessageId: ids.answer1,
      userMessageId: ids.user1,
      trigger: "submit",
      startedAt: at(0),
      durationMs: 10_000,
    },
    {
      ...base,
      id: ids.runs.again,
      assistantMessageId: ids.answer1b,
      userMessageId: ids.user1,
      trigger: "regenerate",
      status: "failed",
      error: {
        kind: "overloaded",
        message: "Overloaded.",
        detail: "HTTP 529 overloaded_error",
      },
      startedAt: at(100),
      durationMs: 1000,
    },
    {
      ...base,
      id: ids.runs.asked,
      assistantMessageId: ids.answer2,
      userMessageId: ids.user2,
      trigger: "submit",
      status: "awaiting-approval",
      startedAt: at(200),
      durationMs: 4000,
    },
    {
      // Approved an hour later: the wait is not the turn's time.
      ...base,
      id: ids.runs.approved,
      assistantMessageId: ids.answer2,
      trigger: "approval",
      permissionMode: "bypass",
      startedAt: at(3800),
      durationMs: 6000,
    },
    {
      ...base,
      id: ids.runs.compact,
      assistantMessageId: ids.answer2,
      trigger: "compact",
      startedAt: at(4000),
      durationMs: 2000,
    },
  ]);
}

async function seedCalls() {
  const model = (
    runId: string | null,
    seconds: number,
    patch: Partial<typeof modelCall.$inferInsert> = {},
  ): typeof modelCall.$inferInsert => ({
    runId,
    userId: alice,
    callKey: id(),
    stepId: id(),
    attempt: 1,
    kept: true,
    requestedModelId: "claude-opus-5-6",
    servedModelId: "claude-opus-5-6",
    totalTokens: 100,
    costNanoUsd: 1_000_000,
    startedAt: at(seconds),
    finishedAt: at(seconds + 1),
    ...patch,
  });
  const recording = id();
  const [job] = await db
    .insert(attachment)
    .values({
      id: recording,
      userId: alice,
      storageKey: id(),
      filename: "call.mp3",
      mediaType: "text/plain",
      byteSize: 1,
      contentHash: "x",
      status: "ready",
      chatId: ids.chat,
      messageId: ids.user1,
    })
    .returning()
    .then(() =>
      db
        .insert(transcription)
        .values({
          attachmentId: recording,
          userId: alice,
          status: "completed",
          format: "mp3",
        })
        .returning({ id: transcription.id }),
    );
  await db.insert(modelCall).values([
    // Just before the run's own row.
    model(ids.runs.first, -0.01, { latencyMs: 500 }),
    model(ids.runs.first, 1, { latencyMs: 500 }),
    model(ids.runs.first, 7, { latencyMs: 500 }),
    model(ids.runs.first, 9, {
      purpose: "title",
      servedModelId: "claude-haiku-5-5",
      costNanoUsd: null,
      unpricedReason: "unknown-model",
    }),
    // Lost to a crash and run again; the second paused for the approval,
    // so it was never flagged as kept.
    model(ids.runs.asked, 200, { kept: false, stepId: "s" }),
    model(ids.runs.asked, 201, {
      kept: false,
      stepId: "s",
      attempt: 2,
      latencyMs: 1000,
    }),
    model(ids.runs.approved, 3801, { stepId: "k" }),
    // The step ran twice at once; the run kept the first.
    model(ids.runs.approved, 3801.5, { kept: false, stepId: "k" }),
    model(ids.runs.compact, 4000, { purpose: "compaction" }),
    model(null, -60, {
      callKey: `transcription:${job?.id}`,
      purpose: "transcription",
      servedModelId: "soniox/stt-async-v5",
      totalTokens: 0,
      costNanoUsd: 4_000_000,
    }),
  ]);
}

async function seedTools() {
  const tool = (
    runId: string,
    messageId: string,
    patch: Partial<typeof toolCall.$inferInsert> & {
      toolCallId: string;
      toolName: string;
    },
  ): typeof toolCall.$inferInsert => ({
    runId,
    messageId,
    userId: alice,
    status: "succeeded",
    attempts: 1,
    ...patch,
  });
  const ticket = {
    toolCallId: "toolu_ticket",
    toolName: "callServerTool",
    input: { server: "Linear", tool: "create_issue", arguments: { a: 1 } },
  };
  const declined = {
    toolCallId: "toolu_declined",
    toolName: "sendNoteToSelf",
    attempts: 0,
  };
  const app = (toolCallId: string) => ({
    toolCallId,
    toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
    startedAt: at(4001),
  });
  await db.insert(toolCall).values([
    tool(ids.runs.first, ids.answer1, {
      toolCallId: "toolu_search",
      toolName: "searchWeb",
      input: { query: "opening hours" },
      output: { results: [] },
      durationMs: 50,
      startedAt: at(2),
    }),
    tool(ids.runs.first, ids.answer1, {
      toolCallId: "toolu_apps",
      toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
      input: {
        tools: [
          { tool_slug: "GMAIL_SEND_EMAIL", arguments: {} },
          { tool_slug: "SLACK_SEND_MESSAGE", arguments: {} },
        ],
      },
      // Asked, and passed over by the next message.
      status: "awaiting-approval",
      approval: "requested",
      attempts: 0,
      createdAt: at(11),
    }),
    // The model got the call wrong and made it again.
    tool(ids.runs.first, ids.answer1, {
      toolCallId: "toolu_invalid",
      toolName: "readWebPage",
      input: { url: "nope" },
      error: "Invalid input",
      status: "failed",
      attempts: 0,
      createdAt: at(11),
    }),
    tool(ids.runs.first, ids.answer1, {
      toolCallId: "toolu_ask",
      toolName: "askUser",
      status: "unanswered",
      attempts: 0,
      createdAt: at(11),
    }),
    tool(ids.runs.asked, ids.answer2, {
      ...ticket,
      status: "awaiting-approval",
      approval: "requested",
      attempts: 0,
      // Written when the run had ended.
      createdAt: at(205),
    }),
    tool(ids.runs.asked, ids.answer2, {
      ...declined,
      status: "awaiting-approval",
      createdAt: at(205),
    }),
    tool(ids.runs.approved, ids.answer2, {
      ...declined,
      status: "denied",
      createdAt: at(3807),
    }),
    // The process died during the call, and Composio's own report of a batch.
    tool(ids.runs.compact, ids.answer2, {
      ...app("toolu_unknown"),
      output: { outcome: "unknown" },
    }),
    tool(ids.runs.compact, ids.answer2, {
      ...app("toolu_partly"),
      output: {
        results: [
          { error: { message: "No such label" } },
          { error: null },
          { error: "" },
        ],
      },
    }),
    tool(ids.runs.compact, ids.answer2, {
      ...app("toolu_dead"),
      status: "running",
    }),
    tool(ids.runs.approved, ids.answer2, {
      ...ticket,
      approval: "approved",
      output: { outcome: "failed", text: "No such project" },
      startedAt: at(3802),
      finishedAt: at(3805),
      durationMs: 20,
    }),
  ]);
  const charge = (
    runId: string,
    chargeKey: string,
    operation: string,
    costNanoUsd: number,
  ) => ({
    runId,
    userId: alice,
    chargeKey,
    toolName: "x",
    operation,
    units: 1,
    pricePerThousandNanoUsd: 0,
    costNanoUsd,
    creditMarkupBps: 0,
    creditMicros: 0,
    createdAt: at(5),
  });
  const { first } = ids.runs;
  await db
    .insert(toolCharge)
    .values([
      charge(
        first,
        `${first}:toolu_search:1:tinyfish.search`,
        "tinyfish.search",
        7_000_000,
      ),
      charge(first, `composio:s:${id()}`, "composio.app-popular", 2_000_000),
      charge(first, `composio:s:${id()}`, "composio.app-popular", 2_000_000),
    ]);
}

beforeAll(async () => {
  alice = await createUser("runs-alice");
  bob = await createUser("runs-bob");
  await seedMessages();
  await seedRuns();
  await seedCalls();
  await seedTools();
});

afterAll(async () => {
  await deleteUsersAndCalls([alice, bob]);
  await closeDb();
});

async function turns() {
  const details = await getChatRunDetails(alice, ids.chat, "en");
  if (!details) {
    throw new Error("no details");
  }
  return details.turns;
}

describe("getChatRunDetails", () => {
  it("lists every turn of every version, oldest first", async () => {
    expect(
      (await turns()).map((turn) => [turn.trigger, turn.prompt, turn.bypass]),
    ).toEqual([
      ["submit", "Look this up", false],
      ["regenerate", "Look this up", false],
      // The approval's run belongs to the turn that asked.
      ["submit", "File a ticket", true],
      ["compact", undefined, false],
    ]);
  });

  it("shows what never ran, what was charged and what came along", async () => {
    const [first] = await turns();
    expect(first?.steps).toMatchObject([
      { type: "model", purpose: "transcription", cost: 0.004 },
      { type: "event", event: "memory" },
      { type: "model", offsetMs: 0 },
      // Where the model made it, not when its row was written.
      { name: "readWebPage", status: "error", error: "Invalid input" },
      { type: "model", offsetMs: 1000 },
      {
        name: "searchWeb",
        target: "opening hours",
        status: "success",
        cost: 0.007,
      },
      { type: "event", event: "requests", units: 2, cost: 0.004 },
      { type: "model", offsetMs: 7000 },
      {
        name: "COMPOSIO_MULTI_EXECUTE_TOOL",
        target: "GMAIL_SEND_EMAIL, SLACK_SEND_MESSAGE",
        status: "skipped",
        note: "Not answered: the user moved on.",
      },
      { name: "askUser", status: "skipped" },
      { type: "model", purpose: "title" },
    ]);
    // Everything with a price, and a word about what has none.
    expect(first?.cost).toBeCloseTo(0.003 + 0.004 + 0.007 + 0.004);
    expect(first?.unpricedCalls).toBe(1);
    // That memories were there, never what they say.
    expect(JSON.stringify(first)).not.toContain("Secret fact");
  });

  it("does not repeat what came with the message for another version", async () => {
    const again = (await turns())[1];
    expect(again?.steps).toMatchObject([
      { type: "error", errorDetail: "HTTP 529 overloaded_error" },
    ]);
    expect(again?.steps).toHaveLength(1);
  });

  it("shows a call once, as it ended, without the wait for the user", async () => {
    const ticket = (await turns())[2];
    expect(ticket?.durationMs).toBe(10_000);
    expect(ticket?.steps).toMatchObject([
      { type: "model", status: "retried", offsetMs: 0 },
      { type: "model", status: "success", offsetMs: 1000 },
      // Before the model answered to it, though its last row came after.
      { status: "skipped", note: "Denied by the user.", offsetMs: 2000 },
      // Four seconds of the first run, then the second one's own time.
      { type: "model", status: "success", offsetMs: 5000 },
      { type: "model", status: "retried", offsetMs: 5500 },
      {
        target: "Linear · create_issue",
        // The step went through; the server said the call failed.
        status: "error",
        approved: true,
        offsetMs: 6000,
        // All of its steps, not the last one's.
        durationMs: 3000,
      },
    ]);
    expect(ticket?.steps).toHaveLength(6);
  });

  it("does not say a call waits once the answer goes on", async () => {
    const running = (status: "running" | "completed") =>
      db.update(run).set({ status }).where(eq(run.id, ids.runs.approved));
    const [denied] = await db
      .delete(toolCall)
      .where(and(eq(toolCall.userId, alice), eq(toolCall.status, "denied")))
      .returning();
    await running("running");
    const call = (await turns())[2]?.steps.find(
      (step) => step.type === "tool" && step.name === "sendNoteToSelf",
    );
    // Its last row is written when the run ends.
    expect(call).toMatchObject({ status: "skipped" });
    await running("completed");
    await db.insert(toolCall).values(denied ? [denied] : []);
  });

  it("does not call unknown, partly failed or dead calls succeeded", async () => {
    const compact = (await turns())[3];
    const calls = compact?.steps.filter((step) => step.type === "tool") ?? [];
    expect(calls.map((call) => [call.status, call.error])).toEqual(
      expect.arrayContaining([
        ["error", "Interrupted: it is not known whether it ran."],
        ["error", "1 action failed."],
        ["interrupted", undefined],
      ]),
    );
    expect(calls).toHaveLength(3);
  });

  it("is null for another user's chat, a missing one and garbage", async () => {
    expect(await getChatRunDetails(bob, ids.chat, "en")).toBeNull();
    expect(await getChatRunDetails(alice, id(), "en")).toBeNull();
    expect(await getChatRunDetails(alice, "x", "en")).toBeNull();
  });
});

describe("getChatToolPayload", () => {
  async function callId(name: string): Promise<string> {
    const step = (await turns())
      .flatMap((turn) => turn.steps)
      .find((entry) => entry.type === "tool" && entry.name === name);
    return step?.id ?? "";
  }

  it("loads one call's input and output", async () => {
    expect(
      await getChatToolPayload(alice, ids.chat, await callId("searchWeb")),
    ).toEqual({ input: { query: "opening hours" }, output: { results: [] } });
  });

  it("reads questions from the message, the only place they are kept", async () => {
    expect(
      await getChatToolPayload(alice, ids.chat, await callId("askUser")),
    ).toEqual({ input: { questions: ["Which one?"] }, output: undefined });
  });

  it("is null for another user, another chat and garbage", async () => {
    const call = await callId("searchWeb");
    expect(await getChatToolPayload(bob, ids.chat, call)).toBeNull();
    expect(await getChatToolPayload(alice, id(), call)).toBeNull();
    expect(await getChatToolPayload(alice, ids.chat, "x")).toBeNull();
  });
});

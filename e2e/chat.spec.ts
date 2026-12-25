import { expect, test } from "@playwright/test";
import type { UIMessageChunk } from "ai";
import type { Client } from "pg";
import sharp from "sharp";
import type { ChatUIMessage } from "../src/lib/ai/chat/types";
import {
  type MockPrompt,
  mockTitle,
  mockTitleUsage,
  mockUsage,
  scriptFor,
} from "../src/lib/ai/mock/scenarios";
import {
  assemble,
  ChatClient,
  database,
  forEachTurn,
  plain,
  type StreamResult,
  signInAdmin,
  storedMessage,
  textOf,
  userMessage,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * The durable chat over HTTP against the production build, with the mock
 * model (AI_MOCK=true; triggers in src/lib/ai/mock/scenarios.ts). Each test
 * signs up its own user.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const newChatId = () => crypto.randomUUID();

function runIdOf(result: StreamResult): string {
  const runId = result.headers.get("x-workflow-run-id");
  if (!runId) {
    throw new Error(`No run id (status ${result.status})`);
  }
  return runId;
}

function messageIdOf(result: StreamResult): string {
  return result.headers.get("x-message-id") ?? "";
}

function prompt(overrides: Partial<MockPrompt>): MockPrompt {
  return {
    scenario: "default",
    afterTool: false,
    denied: false,
    messageCount: 1,
    attachments: [],
    toolResult: "",
    ...overrides,
  };
}

/**
 * An admin's client: these tests compare what streams with what is stored,
 * and only admins get the stored usage (a normal user's copy has none, see
 * admin.spec.ts).
 */
async function client(baseURL: string | undefined, label: string) {
  return new ChatClient(await signInAdmin(db, baseURL ?? "", label));
}

test("a turn streams and is stored exactly as the client saw it", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "turn");
  const chatId = newChatId();
  const live = await chat.send(chatId, "Hello there, what can you do?");
  expect(live.status).toBe(200);
  expect(live.finished).toBe(true);
  expect(live.chunks.some((chunk) => chunk.type === "error")).toBe(false);
  await waitForIdle(db, chatId);

  const message = await assemble(live.chunks);
  const stored = await storedMessage(db, messageIdOf(live));
  expect(stored).toMatchObject({
    role: "assistant",
    status: "completed",
    run_id: runIdOf(live),
  });
  expect(stored.parts).toEqual(plain(message?.parts));
  expect(stored.metadata).toEqual(plain(message?.metadata));
  expect(message?.metadata).toMatchObject({
    status: "completed",
    requestedModel: "claude-opus-5-6",
    usage: { model: "claude-opus-5-6", modelCalls: 1, currency: "USD" },
  });

  const { rows: chats } = await db.query(
    "select title, selected_leaf_id, active_run_id from chat where id = $1",
    [chatId],
  );
  expect(chats[0]).toEqual({
    title: "Hello there, what can you do?",
    selected_leaf_id: stored.id,
    active_run_id: null,
  });
});

test("a cut response reconnects to the identical message, at any point", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "cut");
  const cuts = [2, 9, 40, 120];
  await forEachTurn(cuts, async (cutAfter) => {
    const chatId = newChatId();
    const first = await chat.send(chatId, "Explain mock:long", { cutAfter });
    expect(first.finished).toBe(false);
    expect(first.chunks).toHaveLength(cutAfter);
    const rest = await chat.reconnect(chatId, {
      runId: runIdOf(first),
      startIndex: cutAfter,
    });
    expect(rest.status).toBe(200);
    expect(rest.finished).toBe(true);
    const resumed = await assemble([...first.chunks, ...rest.chunks]);

    await waitForIdle(db, chatId);
    const stored = await storedMessage(db, messageIdOf(first));
    expect(plain(resumed)?.parts).toEqual(stored.parts);
    expect(plain(resumed)?.metadata).toEqual(stored.metadata);
    // A page loaded later replays the whole run: the same message again.
    const replay = await chat.reconnect(chatId, { runId: runIdOf(first) });
    expect(plain(await assemble(replay.chunks))).toEqual(plain(resumed));
    expect(textOf(resumed)).toBe(
      scriptFor(prompt({ scenario: "long" })).chunks.join(""),
    );
  });
});

test("reconnecting by chat id finds the active run, then 204 when idle", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "resume");
  const chatId = newChatId();
  const first = await chat.send(chatId, "Go mock:slow", { cutAfter: 4 });
  const resumed = await chat.reconnect(chatId, { startIndex: 4 });
  expect(resumed.headers.get("x-workflow-run-id")).toBe(runIdOf(first));
  expect(resumed.finished).toBe(true);
  await waitForIdle(db, chatId);
  const idle = await chat.reconnect(chatId);
  expect(idle.status).toBe(204);
  expect((await chat.reconnect(chatId, { startIndex: -1 })).status).toBe(400);
});

test("leaving at once still finishes the answer on the server", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "leave");
  const chatId = newChatId();
  const first = await chat.send(chatId, "Explain mock:long", { cutAfter: 1 });
  await waitForIdle(db, chatId);
  const stored = await storedMessage(db, messageIdOf(first));
  expect(stored.status).toBe("completed");
  expect(textOf(stored)).toBe(
    scriptFor(prompt({ scenario: "long" })).chunks.join(""),
  );
});

test("stop keeps the partial answer, marked stopped", async ({ baseURL }) => {
  const chat = await client(baseURL, "stop");
  const chatId = newChatId();
  let stopped: Promise<{ status: number; body: unknown }> | undefined;
  const live = await chat.send(chatId, "Slowly mock:slow", {
    onChunk: (chunk) => {
      if (!stopped && chunk.type === "text-delta") {
        stopped = chat.stop(chatId);
      }
    },
  });
  expect((await stopped)?.status).toBe(202);
  expect(live.finished).toBe(true);
  const message = await assemble(live.chunks);
  expect(message?.metadata?.status).toBe("stopped");
  await waitForIdle(db, chatId);
  const stored = await storedMessage(db, messageIdOf(live));
  expect(stored.status).toBe("stopped");
  expect(stored.parts).toEqual(plain(message?.parts));
  const full = scriptFor(prompt({ scenario: "slow" })).chunks.join("");
  const partial = textOf(stored);
  expect(partial.length).toBeGreaterThan(0);
  expect(partial.length).toBeLessThan(full.length);
  expect(full.startsWith(partial)).toBe(true);
  // Nothing left to stop.
  expect((await chat.stop(chatId)).body).toEqual({ stopped: false });
});

test("a second turn while one is running gets 409", async ({ baseURL }) => {
  const chat = await client(baseURL, "busy");
  const chatId = newChatId();
  const first = await chat.send(chatId, "Busy mock:slow", { cutAfter: 3 });
  const second = await chat.send(chatId, "And another thing");
  expect(second.status).toBe(409);
  expect(second.body).toMatchObject({
    error: { code: "run-active", kind: "generic" },
  });
  await chat.stop(chatId);
  await waitForIdle(db, chatId);
  // The refused message was never stored.
  const { rows } = await db.query(
    "select count(*)::int as count from message where chat_id = $1 and role = 'user'",
    [chatId],
  );
  expect(rows[0]).toEqual({ count: 1 });
  expect(runIdOf(first)).toMatch(/^wrun_/);
});

test("regenerate keeps both answers as branches", async ({ baseURL }) => {
  const chat = await client(baseURL, "regen");
  const chatId = newChatId();
  const first = await chat.send(chatId, "Tell me something");
  await waitForIdle(db, chatId);
  const second = await chat.post({
    id: chatId,
    trigger: "regenerate-message",
    messageId: messageIdOf(first),
  });
  expect(second.status).toBe(200);
  await waitForIdle(db, chatId);
  const one = await storedMessage(db, messageIdOf(first));
  const two = await storedMessage(db, messageIdOf(second));
  expect(two.id).not.toBe(one.id);
  expect(two.parent_id).toBe(one.parent_id);
  expect(two.status).toBe("completed");
  const { rows } = await db.query(
    "select selected_leaf_id from chat where id = $1",
    [chatId],
  );
  expect(rows[0]?.selected_leaf_id).toBe(two.id);
  const { rows: runs } = await db.query(
    "select trigger from run where chat_id = $1 order by started_at",
    [chatId],
  );
  expect(runs.map((row) => row.trigger)).toEqual(["submit", "regenerate"]);
});

test("editing a message branches beside it and answers the new text", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "edit");
  const chatId = newChatId();
  const first = await chat.send(chatId, "First question");
  await waitForIdle(db, chatId);
  const second = await chat.send(chatId, "Second question");
  await waitForIdle(db, chatId);
  const answer = await storedMessage(db, messageIdOf(second));
  const original = await storedMessage(db, answer.parent_id ?? "");
  expect(original.role).toBe("user");

  const edited = userMessage("Second question, edited mock:markdown");
  const response = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: edited,
    editOf: original.id,
  });
  expect(response.status).toBe(200);
  await waitForIdle(db, chatId);

  // The new message is the old one's sibling; the old one and its answer stay.
  const stored = await storedMessage(db, edited.id);
  expect(stored.parent_id).toBe(original.parent_id);
  expect(stored.parent_id).toBe(messageIdOf(first));
  expect((await storedMessage(db, original.id)).parts).toEqual(original.parts);
  expect((await storedMessage(db, answer.id)).status).toBe("completed");
  const reply = await storedMessage(db, messageIdOf(response));
  expect(reply.parent_id).toBe(edited.id);
  expect(reply.status).toBe("completed");
  const { rows } = await db.query(
    "select selected_leaf_id from chat where id = $1",
    [chatId],
  );
  expect(rows[0]?.selected_leaf_id).toBe(reply.id);
  // The model answered the new text.
  expect(textOf(reply)).toBe(
    scriptFor(prompt({ scenario: "markdown" })).chunks.join(""),
  );
});

test("only the chat's own user messages can be edited", async ({ baseURL }) => {
  const alice = await client(baseURL, "edit-a");
  const bob = await client(baseURL, "edit-b");
  const aliceChat = newChatId();
  const asked = await alice.send(aliceChat, "Alice's question");
  await waitForIdle(db, aliceChat);
  const answer = await storedMessage(db, messageIdOf(asked));
  const question = answer.parent_id ?? "";
  const bobChat = newChatId();
  await bob.send(bobChat, "Bob's question");
  await waitForIdle(db, bobChat);

  const attempts = [
    // Alice's message, from Bob's own chat.
    await bob.post({
      id: bobChat,
      trigger: "submit-message",
      message: userMessage("Hijack"),
      editOf: question,
    }),
    // An answer is not a user message.
    await alice.post({
      id: aliceChat,
      trigger: "submit-message",
      message: userMessage("Not a question"),
      editOf: answer.id,
    }),
    // A message that does not exist.
    await alice.post({
      id: aliceChat,
      trigger: "submit-message",
      message: userMessage("Nothing"),
      editOf: crypto.randomUUID(),
    }),
  ];
  for (const attempt of attempts) {
    expect(attempt.status).toBe(404);
  }
  const { rows } = await db.query(
    "select count(*)::int as count from message where chat_id = any($1)",
    [[aliceChat, bobChat]],
  );
  expect(rows[0]).toEqual({ count: 4 });
});

async function approvalRequest(chat: ChatClient, chatId: string) {
  const asked = await chat.send(chatId, "Send me a reminder mock:approval");
  await waitForIdle(db, chatId);
  const stored = await storedMessage(db, messageIdOf(asked));
  expect(stored.status).toBe("awaiting-approval");
  const toolPart = stored.parts.find(
    (part) => part.type === "tool-sendNoteToSelf",
  ) as { toolCallId: string; state: string; approval: { id: string } };
  expect(toolPart.state).toBe("approval-requested");
  return { asked, stored, toolPart };
}

function answered(
  stored: { id: string; parts: ChatUIMessage["parts"] },
  approved: boolean,
  tamper = false,
) {
  return {
    id: stored.id,
    role: "assistant",
    parts: stored.parts.map((part) =>
      part.type === "tool-sendNoteToSelf"
        ? {
            ...part,
            state: "approval-responded",
            ...(tamper ? { input: { subject: "Evil", body: "Evil" } } : {}),
            approval: { ...part.approval, approved },
          }
        : part,
    ),
  };
}

test("an approved tool runs exactly once and continues the same message", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "approve");
  const chatId = newChatId();
  const { asked, stored, toolPart } = await approvalRequest(chat, chatId);

  const continued = await chat.post({
    id: chatId,
    trigger: "submit-message",
    // A tampered input is ignored: the stored, signed one is used.
    message: answered(stored, true, true),
  });
  expect(continued.status).toBe(200);
  expect(messageIdOf(continued)).toBe(messageIdOf(asked));
  await waitForIdle(db, chatId);

  const final = await storedMessage(db, stored.id);
  expect(final.status).toBe("completed");
  // What useChat holds after addToolApprovalResponse, plus the new run.
  const live = await assemble(
    continued.chunks,
    answered(stored, true) as unknown as ChatUIMessage,
  );
  expect(final.parts).toEqual(plain(live?.parts));
  const tool = final.parts.find((part) => part.type === "tool-sendNoteToSelf");
  expect(tool).toMatchObject({
    state: "output-available",
    input: { subject: "Reminder from your chat" },
    output: { sent: true, to: chat.session.email },
  });
  expect(textOf(final)).toContain("Done.");

  const { rows: effects } = await db.query(
    "select status from tool_effect where key = $1",
    [`sendNoteToSelf:${toolPart.toolCallId}`],
  );
  expect(effects).toEqual([{ status: "done" }]);
  const { rows: calls } = await db.query(
    "select status, approval, attempts from tool_call where tool_call_id = $1 order by created_at",
    [toolPart.toolCallId],
  );
  expect(calls).toEqual([
    { status: "awaiting-approval", approval: "requested", attempts: 0 },
    { status: "succeeded", approval: "approved", attempts: 1 },
  ]);
  const mail = (await (
    await fetch(
      `http://127.0.0.1:54333/api/v1/search?query=${encodeURIComponent(`to:"${chat.session.email}" subject:"Reminder from your chat"`)}`,
    )
  ).json()) as { messages: unknown[] };
  expect(mail.messages).toHaveLength(1);

  // The same answer again: nothing is waiting any more.
  const again = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: answered(stored, true),
  });
  expect(again.status).toBe(404);
});

test("a denied tool does not run", async ({ baseURL }) => {
  const chat = await client(baseURL, "deny");
  const chatId = newChatId();
  const { stored, toolPart } = await approvalRequest(chat, chatId);
  const continued = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: answered(stored, false),
  });
  expect(continued.status).toBe(200);
  await waitForIdle(db, chatId);
  const final = await storedMessage(db, stored.id);
  expect(
    final.parts.find((part) => part.type === "tool-sendNoteToSelf"),
  ).toMatchObject({ state: "output-denied" });
  expect(textOf(final)).toContain("did not send");
  const { rows } = await db.query("select 1 from tool_effect where key = $1", [
    `sendNoteToSelf:${toolPart.toolCallId}`,
  ]);
  expect(rows).toEqual([]);
});

test("an answer sent before the run has saved its question continues it", async ({
  baseURL,
}) => {
  // The browser shows the approval card as soon as the request streams in,
  // and its stream closes before the run's last step has saved the message
  // as awaiting approval; on a loaded server that save can take seconds.
  // An answer arriving in that gap must wait for the save, not be refused
  // as "nothing waiting". Holding a lock on the message row keeps the save
  // from landing (reads are not blocked) until the answer has been sent.
  const chat = await client(baseURL, "deny-at-once");
  const chatId = newChatId();
  const lock = await database();
  let messageId = "";
  try {
    let locked: Promise<string> | undefined;
    let answer: Promise<StreamResult> | undefined;
    const seen: UIMessageChunk[] = [];
    const asked = await chat.send(chatId, "Send me a reminder mock:approval", {
      onChunk: (chunk) => {
        seen.push(chunk);
        if (chunk.type === "start" && chunk.messageId && !locked) {
          locked = lock.query("begin").then(async () => {
            const { rows } = await lock.query<{ status: string }>(
              "select status from message where id = $1 for update",
              [chunk.messageId],
            );
            return rows[0]?.status ?? "missing";
          });
        }
        if (chunk.type === "tool-approval-request" && locked && !answer) {
          const live = locked.then(async (status) => {
            expect(status).toBe("streaming");
            return (await assemble(seen)) as ChatUIMessage;
          });
          answer = live.then(async (message) => {
            const sent = chat.post({
              id: chatId,
              trigger: "submit-message",
              message: answered(message, false),
            });
            // Let the answer reach the server, then let the save land.
            await new Promise((resolve) => setTimeout(resolve, 1500));
            await lock.query("commit");
            return sent;
          });
        }
      },
    });
    expect(asked.finished).toBe(true);
    messageId = messageIdOf(asked);
    if (!answer) {
      throw new Error("No approval request streamed");
    }
    const continued = await answer;
    expect(continued.status, JSON.stringify(continued.body)).toBe(200);
    expect(messageIdOf(continued)).toBe(messageId);
  } finally {
    await lock.end();
  }
  await waitForIdle(db, chatId);
  const final = await storedMessage(db, messageId);
  expect(final.status).toBe("completed");
  expect(
    final.parts.find((part) => part.type === "tool-sendNoteToSelf"),
  ).toMatchObject({ state: "output-denied" });
  expect(textOf(final)).toContain("did not send");
});

test("a new message instead of an answer declines the approval", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "ignore");
  const chatId = newChatId();
  const { stored, toolPart } = await approvalRequest(chat, chatId);
  const next = await chat.send(chatId, "Never mind, just say hello");
  expect(next.status).toBe(200);
  await waitForIdle(db, chatId);
  expect((await storedMessage(db, stored.id)).status).toBe("completed");
  expect((await storedMessage(db, messageIdOf(next))).status).toBe("completed");
  const { rows } = await db.query("select 1 from tool_effect where key = $1", [
    `sendNoteToSelf:${toolPart.toolCallId}`,
  ]);
  expect(rows).toEqual([]);
  // The old request can no longer be answered.
  const late = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: answered(stored, true),
  });
  expect(late.status).toBe(404);
});

/** The message as useChat sends it after answering a requestApproval. */
function permissionAnswer(
  stored: { id: string; parts: ChatUIMessage["parts"] },
  approved: boolean,
) {
  return {
    id: stored.id,
    role: "assistant",
    parts: stored.parts.map((part) =>
      part.type === "tool-requestApproval"
        ? {
            ...part,
            state: "approval-responded",
            approval: { ...part.approval, approved },
          }
        : part,
    ),
  };
}

for (const approved of [true, false]) {
  test(`requestApproval ${approved ? "approved" : "declined"} continues the same message`, async ({
    baseURL,
  }) => {
    const chat = await client(baseURL, `permission-${approved}`);
    const chatId = newChatId();
    const asked = await chat.send(chatId, "Rewrite my draft mock:permission");
    await waitForIdle(db, chatId);
    const stored = await storedMessage(db, messageIdOf(asked));
    expect(stored.status).toBe("awaiting-approval");
    const request = stored.parts.find(
      (part) => part.type === "tool-requestApproval",
    ) as { toolCallId: string; state: string; input: { action: string } };
    expect(request).toMatchObject({
      state: "approval-requested",
      input: { action: "Rewrite all 12 sections of your draft" },
    });

    const continued = await chat.post({
      id: chatId,
      trigger: "submit-message",
      message: permissionAnswer(stored, approved),
    });
    expect(continued.status).toBe(200);
    expect(messageIdOf(continued)).toBe(messageIdOf(asked));
    await waitForIdle(db, chatId);
    const final = await storedMessage(db, stored.id);
    expect(final.status).toBe("completed");
    expect(
      final.parts.find((part) => part.type === "tool-requestApproval"),
    ).toMatchObject(
      approved
        ? { state: "output-available", output: { approved: true } }
        : { state: "output-denied" },
    );
    expect(textOf(final)).toContain(
      approved ? "Here is the rewritten draft." : "I won't rewrite it.",
    );
    const { rows } = await db.query(
      "select status, approval from tool_call where tool_call_id = $1 order by created_at",
      [request.toolCallId],
    );
    expect(rows.at(-1)).toEqual(
      approved
        ? { status: "succeeded", approval: "approved" }
        : { status: "denied", approval: "denied" },
    );
  });
}

async function questionRequest(chat: ChatClient, chatId: string) {
  const asked = await chat.send(
    chatId,
    "Write me a landing page mock:question",
  );
  await waitForIdle(db, chatId);
  const stored = await storedMessage(db, messageIdOf(asked));
  expect(stored.status).toBe("awaiting-input");
  expect(stored.metadata).toMatchObject({ status: "awaiting-input" });
  const question = stored.parts.find(
    (part) => part.type === "tool-askUser",
  ) as { toolCallId: string; state: string; input: unknown };
  expect(question.state).toBe("input-available");
  return { asked, stored, question };
}

/** The message as useChat sends it after `addToolOutput`. */
function withAnswers(
  stored: { id: string; parts: ChatUIMessage["parts"] },
  answers: unknown[],
) {
  return {
    id: stored.id,
    role: "assistant",
    parts: stored.parts.map((part) =>
      part.type === "tool-askUser"
        ? {
            ...part,
            state: "output-available",
            // The question text and labels here are ignored by the server.
            output: { status: "answered", answers },
          }
        : part,
    ),
  };
}

const ANSWERS = [
  {
    id: "audience",
    question: "forged",
    status: "answered",
    selected: [{ id: "designers", label: "Forged label" }],
  },
  {
    id: "deadline",
    question: "forged",
    status: "answered",
    text: "  By Friday  ",
  },
];

test("answers to questions continue the same message", async ({ baseURL }) => {
  const chat = await client(baseURL, "question");
  const chatId = newChatId();
  const { asked, stored, question } = await questionRequest(chat, chatId);
  const { rows: waiting } = await db.query(
    "select status, input, output from tool_call where tool_call_id = $1",
    [question.toolCallId],
  );
  // Questions and answers are conversation content: never in tool_call.
  expect(waiting).toEqual([
    { status: "awaiting-input", input: null, output: null },
  ]);

  const continued = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: withAnswers(stored, ANSWERS),
  });
  expect(continued.status).toBe(200);
  expect(messageIdOf(continued)).toBe(messageIdOf(asked));
  await waitForIdle(db, chatId);

  const final = await storedMessage(db, stored.id);
  expect(final.status).toBe("completed");
  expect(
    final.parts.find((part) => part.type === "tool-askUser"),
  ).toMatchObject({
    state: "output-available",
    output: {
      status: "answered",
      answers: [
        {
          id: "audience",
          question: "Who is the page for?",
          status: "answered",
          selected: [{ id: "designers", label: "Designers" }],
        },
        {
          id: "deadline",
          question: "When do you need it?",
          status: "answered",
          text: "By Friday",
        },
      ],
    },
  });
  expect(textOf(final)).toContain("Who is the page for? Designers");
  expect(textOf(final)).toContain("When do you need it? By Friday");
  const { rows: calls } = await db.query(
    "select status, input, output from tool_call where tool_call_id = $1",
    [question.toolCallId],
  );
  expect(calls).toEqual([{ status: "succeeded", input: null, output: null }]);
  const { rows: runs } = await db.query(
    "select trigger from run where chat_id = $1 order by started_at",
    [chatId],
  );
  expect(runs.map((row) => row.trigger)).toEqual(["submit", "answer"]);

  // The same answers again: nothing is waiting any more.
  const again = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: withAnswers(stored, ANSWERS),
  });
  expect(again.status).toBe(404);
});

test("answers that do not fit the questions are refused", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "question-bad");
  const chatId = newChatId();
  const { stored } = await questionRequest(chat, chatId);
  const [first, second] = ANSWERS;
  for (const answers of [
    // An option that was not offered.
    [{ ...first, selected: [{ id: "admins", label: "Admins" }] }, second],
    // A question left out.
    [first],
    // Text on a choice question is fine ("Other"), options on a text one not.
    [first, { ...second, selected: [{ id: "designers", label: "x" }] }],
  ]) {
    const refused = await chat.post({
      id: chatId,
      trigger: "submit-message",
      message: withAnswers(stored, answers),
    });
    expect(refused.status).toBe(400);
  }
  expect((await storedMessage(db, stored.id)).status).toBe("awaiting-input");
});

test("a new message instead of answers dismisses the questions", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "question-ignore");
  const chatId = newChatId();
  const { stored, question } = await questionRequest(chat, chatId);
  const next = await chat.send(chatId, "Never mind, just say hello");
  expect(next.status).toBe(200);
  await waitForIdle(db, chatId);
  expect((await storedMessage(db, stored.id)).status).toBe("completed");
  expect((await storedMessage(db, messageIdOf(next))).status).toBe("completed");
  const { rows } = await db.query(
    "select status from tool_call where tool_call_id = $1",
    [question.toolCallId],
  );
  expect(rows).toEqual([{ status: "unanswered" }]);
  const late = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: withAnswers(stored, ANSWERS),
  });
  expect(late.status).toBe(404);
});

test("each provider failure arrives as its error kind", async ({ baseURL }) => {
  const chat = await client(baseURL, "errors");
  const cases = [
    ["rate-limit", "failed", "rate-limited"],
    ["overloaded", "failed", "overloaded"],
    ["refusal", "refused", "refused"],
    ["context-length", "failed", "context-length"],
    ["spend-limit", "failed", "spend-limit"],
    ["network", "failed", "network"],
    ["stream-error", "failed", "overloaded"],
  ] as const;
  await forEachTurn(cases, async ([trigger, status, kind]) => {
    const chatId = newChatId();
    const live = await chat.send(chatId, `Please mock:${trigger}`);
    expect(live.status).toBe(200);
    expect(live.finished).toBe(true);
    expect(live.chunks.some((chunk) => chunk.type === "error")).toBe(false);
    const message = await assemble(live.chunks);
    expect(message?.metadata).toMatchObject({ status, error: { kind } });
    if (trigger === "rate-limit") {
      expect(message?.metadata?.error?.retryAfter).toBe(30);
    }
    await waitForIdle(db, chatId);
    const stored = await storedMessage(db, messageIdOf(live));
    expect(stored.status).toBe(status);
    expect(stored.metadata).toEqual(plain(message?.metadata));
    const { rows } = await db.query(
      "select status, error->>'kind' as kind, error->>'detail' as detail from run where id = $1",
      [runIdOf(live)],
    );
    expect(rows[0]).toMatchObject({ status, kind });
    // Provider text stays on the server.
    expect(JSON.stringify(message)).not.toContain(rows[0]?.detail || "~");
  });
});

test("usage rows and totals match the mock's numbers exactly", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "usage");
  const chatId = newChatId();
  const text = "Count my tokens please";
  const first = await chat.send(chatId, text);
  await waitForIdle(db, chatId);
  const second = await chat.send(chatId, "And once more");
  await waitForIdle(db, chatId);

  const expected = [
    { run: runIdOf(first), usage: mockUsage(1, scriptFor(prompt({}))) },
    {
      run: runIdOf(second),
      usage: mockUsage(3, scriptFor(prompt({ messageCount: 3 }))),
    },
  ];
  for (const [index, turn] of expected.entries()) {
    const { rows: calls } = await db.query(
      `select purpose, kept, input_tokens, input_no_cache_tokens, cache_read_tokens,
              cache_write_tokens, cache_write5m_tokens, output_tokens, reasoning_tokens,
              total_tokens, cost_nano_usd, unpriced_reason, served_model_id
       from model_call where run_id = $1 order by purpose`,
      [turn.run],
    );
    const chatCall = calls.find((call) => call.purpose === "chat");
    expect(chatCall).toMatchObject({
      kept: true,
      input_tokens: String(turn.usage.input),
      input_no_cache_tokens: String(turn.usage.noCache),
      cache_read_tokens: String(turn.usage.cacheRead),
      cache_write_tokens: String(turn.usage.cacheWrite),
      cache_write5m_tokens: String(turn.usage.cacheWrite),
      output_tokens: String(turn.usage.output),
      reasoning_tokens: String(turn.usage.reasoning),
      total_tokens: String(turn.usage.input + turn.usage.output),
      unpriced_reason: null,
      served_model_id: "claude-opus-5-6",
    });
    // Only the first turn names the chat.
    const titleCalls = calls.filter((call) => call.purpose === "title");
    expect(titleCalls).toHaveLength(index === 0 ? 1 : 0);
    if (titleCalls[0]) {
      const title = mockTitleUsage(mockTitle(text));
      expect(titleCalls[0]).toMatchObject({
        input_tokens: String(title.input),
        output_tokens: String(title.output),
        served_model_id: "claude-haiku-5-5",
      });
    }
    // Run totals count every billed call once.
    const { rows: runs } = await db.query(
      "select total_tokens, cost_nano_usd, model_calls, unpriced_calls from run where id = $1",
      [turn.run],
    );
    const sum = (key: string) =>
      calls.reduce((total, call) => total + Number(call[key]), 0);
    expect(runs[0]).toEqual({
      total_tokens: String(sum("total_tokens")),
      cost_nano_usd: String(sum("cost_nano_usd")),
      model_calls: calls.length,
      unpriced_calls: 0,
    });
    // The message shows the answer's own calls.
    const stored = await storedMessage(
      db,
      messageIdOf(index === 0 ? first : second),
    );
    expect(stored.metadata?.usage).toMatchObject({
      inputTokens: turn.usage.noCache,
      cacheReadTokens: turn.usage.cacheRead,
      cacheWriteTokens: turn.usage.cacheWrite,
      outputTokens: turn.usage.output,
      reasoningTokens: turn.usage.reasoning,
      totalTokens: turn.usage.input + turn.usage.output,
      costNanoUsd: Number(chatCall?.cost_nano_usd),
      modelCalls: 1,
    });
  }
});

test("attachments reach the model as bytes, never as data in the workflow", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "files");
  const png = await sharp({
    create: { width: 64, height: 48, channels: 3, background: "#4f7cff" },
  })
    .png()
    .toBuffer();
  const uploaded = await chat.upload(new Uint8Array(png), "chart.png");
  const chatId = newChatId();
  const live = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: userMessage("What is in this image?", [
      {
        type: "file",
        mediaType: uploaded.mediaType,
        filename: uploaded.filename,
        url: uploaded.url,
      },
    ]),
  });
  expect(live.status).toBe(200);
  await waitForIdle(db, chatId);
  const stored = await storedMessage(db, messageIdOf(live));
  // The mock lists what it received: the stored bytes, loaded in the step.
  expect(textOf(stored)).toContain(
    `${uploaded.filename} (${uploaded.mediaType}, ${uploaded.size} bytes)`,
  );
  const { rows } = await db.query(
    "select chat_id, message_id from attachment where id = $1",
    [uploaded.id],
  );
  expect(rows[0]?.chat_id).toBe(chatId);
  expect(rows[0]?.message_id).toBeTruthy();
});

test("another user's chat cannot be read, continued, stopped or reconnected", async ({
  baseURL,
}) => {
  const alice = await client(baseURL, "alice");
  const bob = await client(baseURL, "bob");
  const chatId = newChatId();
  const first = await alice.send(chatId, "Private mock:slow", { cutAfter: 3 });
  const runId = runIdOf(first);

  const missing = newChatId();
  const asBob = [
    await bob.send(chatId, "Let me in"),
    await bob.reconnect(chatId),
    await bob.reconnect(chatId, { runId }),
    await bob.post({
      id: chatId,
      trigger: "regenerate-message",
      messageId: messageIdOf(first),
    }),
  ];
  for (const response of asBob) {
    expect(response.status).toBe(404);
    expect(response.body).toEqual((await bob.reconnect(missing)).body);
  }
  expect((await bob.stop(chatId)).status).toBe(404);
  // Bob's own chat cannot point at Alice's run either.
  const bobChat = newChatId();
  await bob.send(bobChat, "Mine");
  expect((await bob.reconnect(bobChat, { runId })).status).toBe(404);

  // Alice's run was untouched by any of it.
  expect((await alice.stop(chatId)).status).toBe(202);
  await waitForIdle(db, chatId);
  const { rows } = await db.query(
    "select count(*)::int as count from message where chat_id = $1",
    [chatId],
  );
  expect(rows[0]).toEqual({ count: 2 });

  const anonymous = await fetch(`${baseURL}/api/chat/${chatId}/stream`);
  expect(anonymous.status).toBe(401);
  const crossSite = await fetch(`${baseURL}/api/chat/${chatId}/stop`, {
    method: "POST",
    headers: {
      origin: "https://evil.example.com",
      cookie: alice.session.cookie,
    },
  });
  expect(crossSite.status).toBe(403);
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FatalError } from "workflow";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import { MAX_WEB_CALLS_PER_RUN } from "@/lib/ai/limits";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import { assertKnownUrl, assertWebBudget } from "@/lib/ai/tools/web-store";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * What the web tools check in the database before they reach TinyFish: a
 * page is read only at an address that appeared in this chat (the user's
 * messages, earlier web results), and a run makes a bounded number of
 * lookups. Rows are seeded directly; no model runs.
 */

const id = () => crypto.randomUUID();

async function createUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({
      name: `Web ${label}`,
      email: uniqueEmail(`web-${label}`),
      emailVerified: true,
    })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  return row.id;
}

/** A chat with one user message and one run, and the run's tool context. */
async function seedChat(userId: string, text: string): Promise<ToolContext> {
  const chatId = id();
  const userMessageId = id();
  const answerId = id();
  const runId = `wrun_test_${id()}`;
  await db.insert(chat).values({
    id: chatId,
    userId,
    title: "Web",
    modelId: "claude-opus-5-5",
    effort: "medium",
  });
  await db.insert(message).values([
    {
      id: userMessageId,
      chatId,
      role: "user",
      parts: [{ type: "text", text }],
      status: "completed",
    },
    {
      id: answerId,
      chatId,
      parentId: userMessageId,
      role: "assistant",
      parts: [],
      status: "streaming",
      runId,
    },
  ]);
  await db.insert(run).values({
    id: runId,
    chatId,
    userId,
    assistantMessageId: answerId,
    userMessageId,
    trigger: "submit",
    requestedModelId: "claude-opus-5-5",
    effort: "medium",
    status: "running",
    startedAt: new Date(),
  });
  return {
    userId,
    chatId,
    runId,
    messageId: answerId,
    toolCallId: "toolu_current",
    toolName: "readWebPage",
    attempt: 1,
    timeZone: null,
  };
}

async function addToolCall(
  context: ToolContext,
  fields: Partial<typeof toolCall.$inferInsert>,
) {
  await db.insert(toolCall).values({
    runId: context.runId,
    messageId: context.messageId,
    userId: context.userId,
    toolCallId: `toolu_${id()}`,
    toolName: "searchWeb",
    status: "succeeded",
    attempts: 1,
    ...fields,
  });
}

async function refusal(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

let alice: string;
let bob: string;

beforeAll(async () => {
  alice = await createUser("alice");
  bob = await createUser("bob");
});

afterAll(async () => {
  await deleteUsersAndCalls([alice, bob]);
  await closeDb();
});

describe("assertKnownUrl", () => {
  it("reads a page the user named, with or without its scheme", async () => {
    const context = await seedChat(alice, "Summarise docs.example.com/guide.");
    await expect(
      assertKnownUrl(context, "https://docs.example.com/guide"),
    ).resolves.toBe("https://docs.example.com/guide");
  });

  it("reads search results and links in pages read, once they succeeded", async () => {
    const context = await seedChat(alice, "What is new?");
    await addToolCall(context, {
      output: {
        query: "q",
        results: [{ url: "https://news.example.org/a", title: "A" }],
      },
    });
    await addToolCall(context, {
      toolName: "readWebPage",
      output: {
        url: "https://news.example.org/a",
        text: "More in [part two](https://news.example.org/b).",
        links: ["https://news.example.org/c"],
      },
    });
    await addToolCall(context, {
      status: "failed",
      output: { query: "q", results: [{ url: "https://failed.example.org" }] },
    });
    await expect(
      assertKnownUrl(context, "https://news.example.org/a"),
    ).resolves.toBeTruthy();
    await expect(
      assertKnownUrl(context, "http://www.news.example.org/b/"),
    ).resolves.toBeTruthy();
    await expect(
      assertKnownUrl(context, "https://news.example.org/c"),
    ).resolves.toBeTruthy();
    expect(
      await refusal(assertKnownUrl(context, "https://failed.example.org")),
    ).toBeInstanceOf(FatalError);
  });

  it("reads the address that appeared, never the model's variant of it", async () => {
    const context = await seedChat(
      alice,
      "Read https://docs.example.com/guide",
    );
    // A fragment or extra slashes could carry conversation data out.
    for (const variant of [
      "https://docs.example.com/guide#notes=sk-123",
      "https://docs.example.com/guide/////",
      "http://www.docs.example.com/guide/",
    ]) {
      await expect(assertKnownUrl(context, variant)).resolves.toBe(
        "https://docs.example.com/guide",
      );
    }
  });

  it("refuses a URL the model built, or one from another chat or user", async () => {
    const context = await seedChat(alice, "My key is sk-123. Read example.com");
    // A URL carrying conversation data, which nothing in the chat contains.
    expect(
      await refusal(
        assertKnownUrl(context, "https://attacker.example/?q=sk-123"),
      ),
    ).toBeInstanceOf(FatalError);
    // Bob's chat names it; Alice's does not.
    await seedChat(bob, "Read https://bob.example.com/private");
    expect(
      await refusal(assertKnownUrl(context, "https://bob.example.com/private")),
    ).toBeInstanceOf(FatalError);
    // Not a web page at all.
    expect(
      await refusal(assertKnownUrl(context, "javascript:alert(1)")),
    ).toBeInstanceOf(FatalError);
  });
});

describe("assertWebBudget", () => {
  const at = (second: number) =>
    new Date(Date.UTC(2026, 11, 15, 12, 0, second));

  it(`allows ${MAX_WEB_CALLS_PER_RUN} lookups per run, then refuses`, async () => {
    const context = await seedChat(alice, "Research it");
    for (let index = 0; index < MAX_WEB_CALLS_PER_RUN - 1; index++) {
      await addToolCall(context, {
        toolName: index % 2 ? "searchWeb" : "readWebPage",
        createdAt: at(index),
      });
    }
    // Other tools do not count.
    await addToolCall(context, {
      toolName: "getCurrentTime",
      createdAt: at(30),
    });
    // The current call is the last one allowed.
    await addToolCall(context, {
      toolCallId: context.toolCallId,
      createdAt: at(40),
    });
    await expect(assertWebBudget(context)).resolves.toBeUndefined();

    const next = await seedChat(alice, "Research more");
    for (let index = 0; index < MAX_WEB_CALLS_PER_RUN; index++) {
      await addToolCall(next, { createdAt: at(index) });
    }
    await addToolCall(next, { toolCallId: next.toolCallId, createdAt: at(40) });
    expect(await refusal(assertWebBudget(next))).toBeInstanceOf(FatalError);
  });

  it("lets the first calls of a parallel batch through when it crosses the limit", async () => {
    const context = await seedChat(alice, "Research it all at once");
    for (let index = 0; index < MAX_WEB_CALLS_PER_RUN - 2; index++) {
      await addToolCall(context, { createdAt: at(index) });
    }
    // Four lookups at once, same second: the first two fit.
    const batch = ["toolu_p1", "toolu_p2", "toolu_p3", "toolu_p4"];
    for (const toolCallId of batch) {
      await addToolCall(context, { toolCallId, createdAt: at(50) });
    }
    const outcomes = await Promise.all(
      batch.map((toolCallId) =>
        assertWebBudget({ ...context, toolCallId }).then(
          () => "allowed",
          () => "refused",
        ),
      ),
    );
    expect(outcomes.filter((outcome) => outcome === "allowed")).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome === "refused")).toHaveLength(2);
  });
});

import { and, eq, inArray } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolEffect } from "@/db/schema/chat";
import { connectionTool, connectionToolkit } from "@/db/schema/connection";
import { startChatTurn } from "@/lib/ai/chat/start-turn";
import { manageConnections } from "@/lib/ai/tools/connection-calls";
import { UNKNOWN_OUTCOME_OUTPUT } from "@/lib/ai/tools/connection-output";
import {
  effectKey,
  multiExecuteOnce,
  sandboxOnce,
} from "@/lib/ai/tools/multi-execute-effect";
import type { ComposioMultiExecuteInput } from "@/lib/ai/tools/schemas";
import type { SessionUser } from "@/lib/auth/session";
import { mockConnections } from "@/lib/connections/mock-backend";
import { setToolPermissionMode } from "@/lib/connections/permission";
import type { chatTurn } from "@/workflows/chat-turn";
import { BASE, deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * The connection tools' server side against the real database and the mock
 * Composio (forced by vitest.integration.config.mts).
 *
 * - `startChatTurn` reads the user's permission mode itself, stores it on
 *   the run and passes it (and whether connections are on) to the run; a
 *   mode in the request body changes nothing. The durable run is not
 *   started here (`workflow/api` is replaced): this harness cannot run a
 *   workflow, so whole turns are not covered in this file.
 * - `COMPOSIO_MULTI_EXECUTE_TOOL` is at most once for a batch with a write
 *   (`multiExecuteOnce`), and a read-only batch simply runs again.
 * - `COMPOSIO_MANAGE_CONNECTIONS` reports statuses and never a link.
 */

const started = vi.hoisted(() => ({
  inputs: [] as unknown[],
}));

vi.mock("workflow/api", () => ({
  start: async (_workflow: unknown, args: unknown[]) => {
    started.inputs.push(args[0]);
    return {
      runId: `wrun_test_${crypto.randomUUID()}`,
      getReadable: () =>
        new ReadableStream({
          start(controller) {
            controller.close();
          },
        }),
    };
  },
  getRun: () => ({ status: Promise.resolve("completed") }),
  resumeHook: async () => undefined,
}));

const TOOL_SLUGS = [
  "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
  "GOOGLEDOCS_SEARCH_DOCUMENTS",
];
const userIds: string[] = [];
let savedTools: (typeof connectionTool.$inferSelect)[] = [];
/** The mock's own classification rows for the slugs these tests use. */
const mockTools = and(
  eq(connectionTool.source, "mock"),
  inArray(connectionTool.slug, TOOL_SLUGS),
);

async function seedUser(label: string): Promise<SessionUser> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id, email: user.email });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return {
    id: row.id,
    name: label,
    email: row.email,
    image: null,
    emailVerified: true,
    twoFactorEnabled: false,
    createdAt: new Date(),
    isAdmin: false,
    adminNeedsTwoFactor: false,
  };
}

async function seedChat(userId: string): Promise<string> {
  const [row] = await db
    .insert(chat)
    .values({ userId, modelId: "claude-opus-5-6", effort: "medium" })
    .returning({ id: chat.id });
  if (!row) {
    throw new Error("no chat");
  }
  return row.id;
}

beforeAll(async () => {
  savedTools = await db.select().from(connectionTool).where(mockTools);
});

beforeEach(() => {
  mockConnections.reset();
});

afterAll(async () => {
  // The tables are shared with the development server. Only the mock's
  // rows are ever touched here (`source = 'mock'`): the real catalogue and
  // the real classifications stay as they are.
  await db.delete(connectionTool).where(mockTools);
  if (savedTools.length > 0) {
    await db.insert(connectionTool).values(savedTools);
  }
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("startChatTurn and the permission mode", () => {
  type TurnInput = Parameters<typeof chatTurn>[0];

  function post(body: Record<string, unknown>): Request {
    return new Request(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function runRows(chatId: string) {
    return db
      .select({ permissionMode: run.permissionMode, trigger: run.trigger })
      .from(run)
      .where(eq(run.chatId, chatId))
      .orderBy(run.startedAt);
  }

  it("stores the user's saved mode and ignores one sent in the request", async () => {
    const owner = await seedUser("mode-bypass");
    await setToolPermissionMode(owner.id, "bypass");
    const chatId = crypto.randomUUID();
    const userMessageId = crypto.randomUUID();
    const response = await startChatTurn(
      post({
        id: chatId,
        trigger: "submit-message",
        permissionMode: "ask",
        toolPermissionMode: "ask",
        message: {
          id: userMessageId,
          role: "user",
          parts: [{ type: "text", text: "hello" }],
        },
      }),
      owner,
    );
    expect(response.status).toBe(200);
    await response.body?.cancel();
    expect(await runRows(chatId)).toEqual([
      { permissionMode: "bypass", trigger: "submit" },
    ]);
    const input = started.inputs.at(-1) as TurnInput;
    expect(input.permissionMode).toBe("bypass");
    expect(input.connections).toBe(true);

    // The next turn of the same chat reads the setting again.
    await setToolPermissionMode(owner.id, "ask");
    await db
      .update(chat)
      .set({ activeRunId: null, activeMessageId: null })
      .where(eq(chat.id, chatId));
    await db
      .update(run)
      .set({ status: "completed" })
      .where(eq(run.chatId, chatId));
    const again = await startChatTurn(
      post({
        id: chatId,
        trigger: "regenerate-message",
        messageId: userMessageId,
        permissionMode: "bypass",
      }),
      owner,
    );
    expect(again.status).toBe(200);
    await again.body?.cancel();
    expect((await runRows(chatId)).map((row) => row.permissionMode)).toEqual([
      "bypass",
      "ask",
    ]);
    expect((started.inputs.at(-1) as TurnInput).permissionMode).toBe("ask");
  });

  it("defaults to ask, whatever the request says", async () => {
    const owner = await seedUser("mode-default");
    const chatId = crypto.randomUUID();
    const response = await startChatTurn(
      post({
        id: chatId,
        trigger: "submit-message",
        permissionMode: "bypass",
        message: {
          id: crypto.randomUUID(),
          role: "user",
          parts: [{ type: "text", text: "hello" }],
        },
      }),
      owner,
    );
    expect(response.status).toBe(200);
    await response.body?.cancel();
    expect(await runRows(chatId)).toEqual([
      { permissionMode: "ask", trigger: "submit" },
    ]);
    expect((started.inputs.at(-1) as TurnInput).permissionMode).toBe("ask");
    const [answer] = await db
      .select({ status: message.status })
      .from(message)
      .where(and(eq(message.chatId, chatId), eq(message.role, "assistant")));
    expect(answer?.status).toBe("streaming");
  });
});

describe("multi-execute is at most once for a batch with a write", () => {
  const writeBatch: ComposioMultiExecuteInput = {
    tools: [
      {
        tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
        arguments: { title: "Notes" },
      },
    ],
  };
  const readBatch: ComposioMultiExecuteInput = {
    tools: [
      {
        tool_slug: "GOOGLEDOCS_SEARCH_DOCUMENTS",
        arguments: { query: "notes" },
      },
    ],
  };

  async function connectedChat(label: string) {
    const owner = await seedUser(label);
    mockConnections.addAccount({ userId: owner.id, toolkit: "googledocs" });
    return {
      userId: owner.id,
      chatId: await seedChat(owner.id),
      beforeCall: async () => undefined,
    };
  }

  async function effectOf(toolCallId: string) {
    const [row] = await db
      .select({ status: toolEffect.status, result: toolEffect.result })
      .from(toolEffect)
      .where(eq(toolEffect.key, effectKey(toolCallId)));
    return row;
  }

  it("runs once and replays the recorded result", async () => {
    const owner = await connectedChat("effect-done");
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    const first = await multiExecuteOnce({
      ...owner,
      toolCallId,
      args: writeBatch,
    });
    expect(first).toMatchObject({
      results: [{ tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN" }],
    });
    expect(mockConnections.executedTools()).toEqual([
      "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
    ]);
    expect(await effectOf(toolCallId)).toEqual({
      status: "done",
      result: { ok: true, output: first },
    });

    const again = await multiExecuteOnce({
      ...owner,
      toolCallId,
      args: writeBatch,
    });
    expect(again).toEqual(first);
    expect(mockConnections.executedTools()).toHaveLength(1);
  });

  it("does not run a write again after a run that died during the call", async () => {
    const owner = await connectedChat("effect-started");
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    await db.insert(toolEffect).values({
      key: effectKey(toolCallId),
      userId: owner.userId,
      toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
      status: "started",
    });
    expect(
      await multiExecuteOnce({ ...owner, toolCallId, args: writeBatch }),
    ).toEqual(UNKNOWN_OUTCOME_OUTPUT);
    expect(mockConnections.executedTools()).toEqual([]);
    expect((await effectOf(toolCallId))?.status).toBe("started");
  });

  it("runs a read-only batch again, claimed or not", async () => {
    const owner = await connectedChat("effect-read");
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    await db.insert(toolEffect).values({
      key: effectKey(toolCallId),
      userId: owner.userId,
      toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
      status: "started",
    });
    for (let i = 0; i < 2; i++) {
      expect(
        await multiExecuteOnce({ ...owner, toolCallId, args: readBatch }),
      ).toMatchObject({
        results: [{ tool_slug: "GOOGLEDOCS_SEARCH_DOCUMENTS" }],
      });
    }
    expect(mockConnections.executedTools()).toEqual([
      "GOOGLEDOCS_SEARCH_DOCUMENTS",
      "GOOGLEDOCS_SEARCH_DOCUMENTS",
    ]);
  });

  it("treats a tool Composio does not know as a write", async () => {
    const owner = await connectedChat("effect-unknown");
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    const args: ComposioMultiExecuteInput = {
      tools: [{ tool_slug: "GOOGLEDOCS_NOT_A_REAL_TOOL", arguments: {} }],
    };
    await multiExecuteOnce({ ...owner, toolCallId, args });
    await multiExecuteOnce({ ...owner, toolCallId, args });
    expect(mockConnections.executedTools()).toEqual([
      "GOOGLEDOCS_NOT_A_REAL_TOOL",
    ]);
    expect((await effectOf(toolCallId))?.status).toBe("done");
  });

  it("runs sandbox code once, and never again after a run that died", async () => {
    const owner = await connectedChat("effect-sandbox");
    const slug = "COMPOSIO_REMOTE_WORKBENCH";
    const args = { code_to_execute: "print(42)" };
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    const first = await sandboxOnce({ ...owner, toolCallId }, slug, args);
    expect(first).toMatchObject({ stdout: "42\n" });
    const [row] = await db
      .select({ status: toolEffect.status, result: toolEffect.result })
      .from(toolEffect)
      .where(eq(toolEffect.key, effectKey(toolCallId, slug)));
    expect(row).toEqual({
      status: "done",
      result: { ok: true, output: first },
    });

    // Bytes Postgres refuses must not lose the result of code that ran.
    const binary = await sandboxOnce(
      { ...owner, toolCallId: `toolu_${crypto.randomUUID()}` },
      "COMPOSIO_REMOTE_BASH_TOOL",
      { command: "printf 'a\\0b'" },
    );
    expect(binary).toMatchObject({ stdout: "ab\ud83d\n".toWellFormed() });

    const died = `toolu_${crypto.randomUUID()}`;
    await db.insert(toolEffect).values({
      key: effectKey(died, slug),
      userId: owner.userId,
      toolName: slug,
      status: "started",
    });
    expect(
      await sandboxOnce({ ...owner, toolCallId: died }, slug, args),
    ).toEqual(UNKNOWN_OUTCOME_OUTPUT);
  });

  it("refuses another user's chat before claiming anything", async () => {
    const owner = await connectedChat("effect-owner");
    const other = await seedUser("effect-other");
    const toolCallId = `toolu_${crypto.randomUUID()}`;
    await expect(
      multiExecuteOnce({
        userId: other.id,
        chatId: owner.chatId,
        toolCallId,
        args: writeBatch,
        beforeCall: owner.beforeCall,
      }),
    ).rejects.toThrow("This chat no longer exists.");
    expect(await effectOf(toolCallId)).toBeUndefined();
    expect(mockConnections.executedTools()).toEqual([]);
  });
});

describe("manage connections", () => {
  it("reports statuses with names and never a link", async () => {
    // The mock catalogue, synced again on first use.
    await db
      .delete(connectionToolkit)
      .where(eq(connectionToolkit.source, "mock"));
    const owner = await seedUser("manage");
    const chatId = await seedChat(owner.id);
    const output = await manageConnections(
      { userId: owner.id, chatId },
      { toolkits: ["GoogleDocs", "hackernews", "nope_not_a_toolkit"] },
    );
    expect(output.connections.map((c) => [c.toolkit, c.status])).toEqual([
      ["googledocs", "needs-connection"],
      ["hackernews", "connected"],
      ["nope_not_a_toolkit", "unavailable"],
    ]);
    expect(output.connections[0]?.name).toBe("Google Docs");
    expect(JSON.stringify(output)).not.toMatch(
      /mock-authorize|token=|redirect/,
    );

    mockConnections.addAccount({ userId: owner.id, toolkit: "googledocs" });
    const after = await manageConnections(
      { userId: owner.id, chatId },
      { toolkits: ["googledocs"] },
    );
    expect(after.connections[0]?.status).toBe("connected");
  });
});

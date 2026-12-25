import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import { uniqueEmail } from "./auth-harness";

/** People with a chat, and calls to their servers, for the MCP tests. */

const users: string[] = [];

export interface Person {
  userId: string;
  sessionId: string;
  chatId: string;
}

export async function person(): Promise<Person> {
  const [row] = await db
    .insert(user)
    .values({ name: "Mcp", email: uniqueEmail("mcp"), emailVerified: true })
    .returning({ id: user.id });
  const userId = row?.id as string;
  users.push(userId);
  const [signedIn] = await db
    .insert(session)
    .values({
      userId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 3_600_000),
    })
    .returning({ id: session.id });
  const [created] = await db
    .insert(chat)
    .values({ userId, modelId: "claude-opus-5-6", effort: "medium" })
    .returning({ id: chat.id });
  return {
    userId,
    sessionId: signedIn?.id as string,
    chatId: created?.id as string,
  };
}

/** A running tool call of the person's chat, as `runTool` sets it up. */
export async function toolContext(
  owner: Person,
  {
    toolName = "callServerTool",
    approval = "approved",
    mode = "ask",
  }: {
    toolName?: ToolContext["toolName"];
    approval?: "approved" | "not-required";
    mode?: "ask" | "bypass";
  } = {},
): Promise<ToolContext> {
  const runId = `wrun_mcp_${randomUUID()}`;
  const messageId = randomUUID();
  const toolCallId = `call_${randomUUID()}`;
  await db.insert(message).values({
    id: messageId,
    chatId: owner.chatId,
    role: "assistant",
    parts: [],
    status: "streaming",
  });
  await db.insert(run).values({
    id: runId,
    chatId: owner.chatId,
    userId: owner.userId,
    assistantMessageId: messageId,
    trigger: "submit",
    requestedModelId: "claude-opus-5-6",
    effort: "medium",
    permissionMode: mode,
    startedAt: new Date(),
  });
  await db.insert(toolCall).values({
    runId,
    messageId,
    userId: owner.userId,
    toolCallId,
    toolName,
    input: {},
    status: "running",
    approval,
    attempts: 1,
  });
  return {
    userId: owner.userId,
    chatId: owner.chatId,
    runId,
    messageId,
    toolCallId,
    toolName,
    attempt: 1,
    timeZone: null,
  };
}

export async function deletePeople() {
  for (const id of users.splice(0)) {
    await db.delete(user).where(eq(user.id, id));
  }
}

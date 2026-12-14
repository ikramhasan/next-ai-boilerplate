import "server-only";
import { streamText } from "ai";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { chat } from "@/db/schema/chat";
import { TITLE_MAX_CHARS, TITLE_MAX_OUTPUT_TOKENS } from "@/lib/ai/limits";
import type { ChatModelSpec } from "./model";
import { chatModel } from "./model-factory";
import { refreshRunTotals, waitForRun } from "./usage-store";

const TITLE_PROMPT =
  "Write a title of at most six words for a conversation that starts with the user's message below. Reply with the title only: no quotes, no trailing punctuation.";

/** Clean a model-written title: one line, no quotes, bounded. */
function cleanTitle(raw: string): string | null {
  const title = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/^["'“”‘’#*\s]+|["'“”‘’.*\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (title.length === 0) {
    return null;
  }
  return title.length > TITLE_MAX_CHARS
    ? `${title.slice(0, TITLE_MAX_CHARS - 1).trimEnd()}…`
    : title;
}

/**
 * Generate and store the chat's title, unless it already has one (the user
 * renamed it, or an earlier execution of the step got there first). Runs
 * in a step; the call is metered into the run, whose totals are refreshed.
 */
export async function writeChatTitle(input: {
  chatId: string;
  runId: string;
  userText: string;
  spec: ChatModelSpec;
}): Promise<void> {
  await waitForRun(input.runId, {
    userId: input.spec.userId,
    chatId: input.chatId,
  });
  const [current] = await db
    .select({ title: chat.title })
    .from(chat)
    .where(eq(chat.id, input.chatId));
  if (!current || current.title !== null) {
    return;
  }
  const result = streamText({
    model: chatModel(input.spec),
    system: TITLE_PROMPT,
    prompt: input.userText.slice(0, 4000),
    maxOutputTokens: TITLE_MAX_OUTPUT_TOKENS,
    providerOptions: { anthropic: { effort: "low" } },
  });
  const title = cleanTitle(await result.text);
  await refreshRunTotals(input.runId);
  if (!title) {
    return;
  }
  await db
    .update(chat)
    .set({ title })
    .where(and(eq(chat.id, input.chatId), isNull(chat.title)));
}

import "server-only";
import { setImmediate as nextTurn } from "node:timers/promises";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/db/client";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import { branchedToolOutputs } from "@/lib/ai/chat/branched-tools";
import { MAX_WEB_CALLS_PER_RUN } from "@/lib/ai/limits";
import type { ToolContext } from "./run-tool";
import { WEB_TOOLS } from "./schemas";
import {
  parseWebUrl,
  textOfParts,
  urlKey,
  urlsIn,
  urlsOfOutput,
} from "./web-urls";

/*
 * What the web tools check in the database before they reach TinyFish:
 * the run's budget of lookups, and whether a page may be read at all.
 */

const WEB_TOOL_NAMES = [...WEB_TOOLS];

/**
 * Refuse a lookup past `MAX_WEB_CALLS_PER_RUN` in this run. Only the web
 * calls created before this one count (by `created_at`, then id): when the
 * model asks for several lookups at once and they cross the limit, the
 * first ones still run. The order never changes, so a retried step decides
 * the same way.
 */
export async function assertWebBudget(context: ToolContext): Promise<void> {
  const earlier = await db
    .select({ id: toolCall.id })
    .from(toolCall)
    .where(
      and(
        eq(toolCall.runId, context.runId),
        inArray(toolCall.toolName, WEB_TOOL_NAMES),
        ne(toolCall.toolCallId, context.toolCallId),
        sql`(${toolCall.createdAt}, ${toolCall.id}) < (
          select created_at, id from tool_call
          where run_id = ${context.runId}
            and tool_call_id = ${context.toolCallId}
        )`,
      ),
    )
    .limit(MAX_WEB_CALLS_PER_RUN);
  if (earlier.length >= MAX_WEB_CALLS_PER_RUN) {
    throw new FatalError(
      `This answer has used all ${MAX_WEB_CALLS_PER_RUN} web lookups it may make. Answer with what you found, and say what you could not check.`,
    );
  }
}

/**
 * Refuse a URL that did not appear in this chat: in the user's messages, a
 * search result or a page read before (`web-urls.ts` says why). Returns the
 * address to read: the one that appeared, never the model's. URLs that only
 * differ in what `urlKey` ignores (a fragment, trailing slashes, "www.")
 * are the same page, so a model could otherwise append data to a known
 * address and have it fetched.
 */
export async function assertKnownUrl(
  context: ToolContext,
  raw: string,
): Promise<string> {
  const url = parseWebUrl(raw);
  const key = url ? urlKey(url.href) : null;
  if (!(url && key)) {
    throw new FatalError("That is not the address of a web page.");
  }
  const [userTexts, outputs, branched] = await Promise.all([
    db
      .select({ parts: message.parts })
      .from(message)
      .innerJoin(chat, eq(chat.id, message.chatId))
      .where(
        and(
          eq(message.chatId, context.chatId),
          eq(chat.userId, context.userId),
          eq(message.role, "user"),
        ),
      )
      .orderBy(asc(message.createdAt)),
    db
      .select({ output: toolCall.output })
      .from(toolCall)
      .innerJoin(run, eq(run.id, toolCall.runId))
      .where(
        and(
          eq(run.chatId, context.chatId),
          eq(toolCall.userId, context.userId),
          inArray(toolCall.toolName, WEB_TOOL_NAMES),
          eq(toolCall.status, "succeeded"),
        ),
      )
      .orderBy(asc(toolCall.createdAt)),
    branchedToolOutputs(context, WEB_TOOL_NAMES),
  ]);
  // One text at a time, only until the address is found, and letting other
  // requests in between: a chat can hold megabytes.
  const texts = [
    ...userTexts.map((row) => () => urlsIn(textOfParts(row.parts))),
    ...branched.map((output) => () => urlsOfOutput(output)),
    ...outputs.map((row) => () => urlsOfOutput(row.output)),
  ];
  let known: string | undefined;
  for (const read of texts) {
    known = read().get(key);
    if (known) {
      break;
    }
    await nextTurn();
  }
  if (!known) {
    throw new FatalError(
      "Only pages whose address appeared in this chat can be read: in the user's messages, in search results or in pages read before. Search for the page first, then read a result.",
    );
  }
  return known;
}

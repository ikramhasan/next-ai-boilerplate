import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/db/client";
import { chat, message, run, toolCall } from "@/db/schema/chat";
import { MAX_WEB_CALLS_PER_RUN } from "@/lib/ai/limits";
import type { ToolContext } from "./run-tool";
import { WEB_TOOLS } from "./schemas";
import {
  parseWebUrl,
  textOfParts,
  urlKey,
  urlKeysIn,
  urlKeysOfOutput,
} from "./web-urls";

/*
 * What the web tools check in the database before they reach TinyFish:
 * the run's budget of lookups, and whether a page may be read at all.
 */

const WEB_TOOL_NAMES = [...WEB_TOOLS];

/** Refuse a lookup past `MAX_WEB_CALLS_PER_RUN` in this run. */
export async function assertWebBudget(context: ToolContext): Promise<void> {
  // Every other web call of the run (this one's row exists already).
  const others = await db
    .select({ id: toolCall.id })
    .from(toolCall)
    .where(
      and(
        eq(toolCall.runId, context.runId),
        inArray(toolCall.toolName, WEB_TOOL_NAMES),
        ne(toolCall.toolCallId, context.toolCallId),
      ),
    )
    .limit(MAX_WEB_CALLS_PER_RUN);
  if (others.length >= MAX_WEB_CALLS_PER_RUN) {
    throw new FatalError(
      `This answer has used all ${MAX_WEB_CALLS_PER_RUN} web lookups it may make. Answer with what you found, and say what you could not check.`,
    );
  }
}

/**
 * Refuse a URL that did not appear in this chat: in the user's messages, a
 * search result or a page read before (`web-urls.ts` says why). Returns the
 * URL to read.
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
  const [userTexts, outputs] = await Promise.all([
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
      ),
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
      ),
  ]);
  const known = new Set<string>();
  for (const row of userTexts) {
    for (const found of urlKeysIn(textOfParts(row.parts))) {
      known.add(found);
    }
  }
  for (const row of outputs) {
    for (const found of urlKeysOfOutput(row.output)) {
      known.add(found);
    }
  }
  if (!known.has(key)) {
    throw new FatalError(
      "Only pages whose address appeared in this chat can be read: in the user's messages, in search results or in pages read before. Search for the page first, then read a result.",
    );
  }
  return url.href;
}

import { log } from "@/lib/log";
import "server-only";
import type { AnthropicProviderOptions } from "@ai-sdk/anthropic";
import { asSchema, type ModelMessage, streamText, type ToolSet } from "ai";
import { COMPACTION_TIMEOUT_MS, MAX_OUTPUT_TOKENS } from "@/lib/ai/limits";
import type { Effort } from "@/lib/ai/models";
import { chatTools } from "@/lib/ai/tools/registry";
import { activeToolNames, type ChatToolFeatures } from "@/lib/ai/tools/schemas";
import { type CompactionBlock, compactionOf } from "./compaction";
import { compactionFor, saveCompaction } from "./compaction-store";
import type { ChatModelSpec } from "./model";
import { chatModel } from "./model-factory";
import { systemInstructions } from "./system-prompt";
import { estimatePromptTokens } from "./usage-iterations";
import { waitForRun } from "./usage-store";

/*
 * The summarization call of a turn that compacts (`compaction.ts`), run by
 * the `compactConversation` step, and of "Compact now" (`compact-now.ts`),
 * run by `summarizeChat`. Same model, system prompt, tools and
 * thinking settings as the answer that follows (the API asks for that,
 * and it keeps the conversation's cached prefix), plus
 * `compaction: { type: "summarize" }`: the response is one signed
 * `compaction` block and no reply. Metered and charged like any call
 * (purpose `compaction`, part of the answer's credits).
 */

/**
 * The tool definitions the answer sends, without their `execute`: the
 * summarizer reads them (they are part of the prompt) but never runs one.
 */
function toolDefinitions(): ToolSet {
  return Object.fromEntries(
    Object.entries(chatTools).map(
      ([name, { execute: _run, ...definition }]) => [name, definition],
    ),
  ) as ToolSet;
}

/**
 * Roughly what the context holds right after a summary: the system prompt,
 * the tools and the block. An estimate (nothing has read it yet), until the
 * next answer reports the real figure.
 */
export async function estimateCompactedContext(
  summary: string,
  features: ChatToolFeatures,
): Promise<number> {
  const active = new Set<string>(activeToolNames(features));
  const tools = await Promise.all(
    Object.entries(toolDefinitions())
      .filter(([name]) => active.has(name))
      .map(async ([name, tool]) => [
        name,
        tool.description,
        JSON.stringify(await asSchema(tool.inputSchema).jsonSchema),
      ]),
  );
  return estimatePromptTokens([systemInstructions(features), tools, summary]);
}

/**
 * Summarize `messages` (every message before the turn's user message, or
 * through the answer it was asked for at) and store the block for
 * `messageId`. Returns the block, or null when no
 * summary came back: the turn then goes on with the whole history, and a
 * later turn tries again. A re-run finds the summary it already stored.
 */
export async function runCompaction(input: {
  runId: string;
  chatId: string;
  messageId: string;
  messages: ModelMessage[];
  spec: ChatModelSpec;
  features: ChatToolFeatures;
  effort: Effort;
  /**
   * The conversation's prompt cache is probably still alive
   * (`TurnCompaction.warmCache`): read it and write the rest. Otherwise
   * only the system prompt and tools are cached: the summary replaces the
   * conversation, so writing it to the cache would pay for an entry that is
   * never read.
   */
  warmCache: boolean;
  /** Asked for by the user: `messageId` is the answer it goes through. */
  atAnswer?: boolean;
  /** The user stopped it: the call is cut off and nothing is stored. */
  abortSignal?: AbortSignal;
}): Promise<CompactionBlock | null> {
  await waitForRun(input.runId, {
    userId: input.spec.userId,
    chatId: input.chatId,
  });
  const stored = await compactionFor(input.chatId, input.messageId);
  if (stored) {
    return stored;
  }
  const anthropic = {
    // As the answer sends them (`chat-turn.ts`; the same effort keeps the
    // cached prefix), without fallbacks: a declined summary just means no
    // compaction this turn.
    thinking: { type: "adaptive", display: "summarized" },
    effort: input.effort,
    ...(input.warmCache
      ? { cacheControl: { type: "ephemeral" as const } }
      : {}),
    compaction: { type: "summarize" },
  } satisfies AnthropicProviderOptions;
  try {
    const result = streamText({
      model: chatModel(input.spec),
      system: systemInstructions(input.features),
      messages: input.messages,
      tools: toolDefinitions(),
      activeTools: activeToolNames(input.features),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // The block arrives whole at the end, with nothing streamed before it
      // (no first-chunk or between-chunk deadline can apply), after reading
      // the whole conversation: one deadline for the call.
      timeout: { totalMs: COMPACTION_TIMEOUT_MS },
      abortSignal: input.abortSignal,
      providerOptions: { anthropic },
    });
    const summary = compactionOf(await result.content);
    if (!summary) {
      log.warn(
        `[chat] compaction returned no summary (${input.spec.modelId}, finish ${await result.finishReason})`,
      );
      return null;
    }
    return await saveCompaction({
      chatId: input.chatId,
      runId: input.runId,
      modelId: input.spec.modelId,
      block: { messageId: input.messageId, ...summary },
      atAnswer: input.atAnswer,
    });
  } catch (error) {
    if (input.abortSignal?.aborted) {
      return null;
    }
    // The error's name only: a failed insert's message would carry the
    // summary (conversation content) into the server log.
    log.error(
      `[chat] compaction failed (${input.spec.modelId}): ${error instanceof Error ? error.name : typeof error}`,
    );
    return null;
  }
}

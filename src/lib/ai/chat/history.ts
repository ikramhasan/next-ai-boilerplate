import { convertToModelMessages, type ModelMessage, type TextPart } from "ai";
import { attachmentIdFromUrl } from "@/lib/attachments/url";
import { isMemoryPart } from "@/lib/memory/snapshot";
import { attachmentRef } from "./attachment-ref";
import {
  afterCompaction,
  type CompactionBlock,
  compactionMessage,
} from "./compaction";
import { DISMISSED_OUTPUT, isPendingQuestion } from "./questions";
import type { ChatUIMessage, ChatUIMessagePart } from "./types";

/*
 * Stored messages -> model input.
 *
 * History is replayed exactly as stored (byte-for-byte the same model input
 * every turn, which keeps the prompt cache warm and satisfies Claude's
 * binding of thinking blocks to the conversation prefix), with one
 * deterministic cleanup for turns that never finished (stopped, failed,
 * crashed, or left waiting for an approval that never came):
 *
 * - reasoning without a signature (cut off mid-thought) is dropped; Claude
 *   rejects unsigned thinking blocks;
 * - tool calls without a result (`input-streaming`, `input-available`, or an
 *   approval that was granted but never ran) are dropped;
 * - an approval request the user never answered becomes a denial, and
 *   questions (`askUser`) the user moved on from get a "dismissed" output,
 *   so every tool call in the history has a result;
 * - empty text parts go, and an assistant message left with nothing to say
 *   is skipped.
 *
 * A `data-memory` part (the snapshot of the user's saved memories, written
 * by the server into a user message) is kept and becomes a text part with
 * exactly its stored text, in its position. Any other data part goes.
 *
 * The message being continued by an approval run keeps its approval answers
 * untouched: the agent needs them to run (or skip) the tool.
 *
 * After a compaction (`compaction.ts`) the model reads the summary first,
 * then the branch from the summary's user message on (or what follows the
 * answer it was asked for at): the messages it covers are left out, exactly
 * as the API expects.
 */

type LoosePart = Record<string, unknown> & { type: string };

function isToolPart(part: LoosePart): boolean {
  return part.type.startsWith("tool-") || part.type === "dynamic-tool";
}

function hasSignature(part: LoosePart): boolean {
  const metadata = part.providerMetadata;
  if (typeof metadata !== "object" || metadata === null) {
    return false;
  }
  const anthropic = (metadata as Record<string, unknown>).anthropic;
  if (typeof anthropic !== "object" || anthropic === null) {
    return false;
  }
  const { signature, redactedData } = anthropic as Record<string, unknown>;
  return (
    (typeof signature === "string" && signature.length > 0) ||
    (typeof redactedData === "string" && redactedData.length > 0)
  );
}

const UNANSWERED = "The user did not respond to the approval request.";

/** A request or questions the user moved on from, as they ended. */
function settledPart(part: LoosePart): LoosePart {
  if (part.state === "approval-requested") {
    const approval = (part.approval ?? {}) as Record<string, unknown>;
    return {
      ...part,
      state: "output-denied",
      approval: { ...approval, approved: false, reason: UNANSWERED },
    };
  }
  return isPendingQuestion(part)
    ? { ...part, state: "output-available", output: DISMISSED_OUTPUT }
    : part;
}

/**
 * A message the user moved on from instead of answering, for the chat: its
 * requests are over, as the model is told. The stored message still says
 * they wait, and switching versions can make it the latest one again, with
 * an answer the server would refuse. Nothing stored changes.
 */
export function settleUnanswered(message: ChatUIMessage): ChatUIMessage {
  return {
    ...message,
    parts: (message.parts as unknown as LoosePart[]).map(
      settledPart,
    ) as unknown as ChatUIMessagePart[],
  };
}

function cleanToolPart(
  part: LoosePart,
  keepApprovals: boolean,
): LoosePart | null {
  switch (part.state) {
    case "output-available":
    case "output-error":
    case "output-denied":
      return part;
    case "approval-responded":
      return keepApprovals ? part : null;
    case "approval-requested":
      return keepApprovals ? part : settledPart(part);
    default:
      // input-streaming / input-available: the call never got a result.
      return isPendingQuestion(part) ? settledPart(part) : null;
  }
}

function cleanFilePart(part: LoosePart): LoosePart | null {
  const id =
    typeof part.url === "string" ? attachmentIdFromUrl(part.url) : null;
  // Only our own attachment URLs are ever stored; anything else is dropped
  // rather than fetched.
  return id ? { ...part, url: attachmentRef(id) } : null;
}

function cleanPart(part: LoosePart, keepApprovals: boolean): LoosePart | null {
  if (part.type === "reasoning") {
    return hasSignature(part) ? part : null;
  }
  if (part.type === "text") {
    return typeof part.text === "string" && part.text.length > 0 ? part : null;
  }
  if (part.type === "file") {
    return cleanFilePart(part);
  }
  if (isToolPart(part)) {
    return cleanToolPart(part, keepApprovals);
  }
  if (part.type.startsWith("data-")) {
    return isMemoryPart(part) ? part : null;
  }
  return part;
}

function hasContent(parts: LoosePart[]): boolean {
  return parts.some((part) => part.type !== "step-start");
}

/**
 * The history as the model sees it, in UI-message form. `continuing` marks
 * the last message as the assistant message an approval run continues.
 */
export function cleanHistory(
  messages: readonly ChatUIMessage[],
  { continuing = false }: { continuing?: boolean } = {},
): ChatUIMessage[] {
  const out: ChatUIMessage[] = [];
  for (const [index, message] of messages.entries()) {
    const keepApprovals = continuing && index === messages.length - 1;
    const parts = (message.parts as unknown as LoosePart[])
      .map((part) => cleanPart(part, keepApprovals))
      .filter((part): part is LoosePart => part !== null);
    if (hasContent(parts)) {
      out.push({
        id: message.id,
        role: message.role,
        parts: parts as unknown as ChatUIMessagePart[],
      });
    }
  }
  return out;
}

/**
 * A data part as the model reads it: a memory snapshot is a text part with
 * its stored text, byte for byte (never rendered again from entries).
 */
function convertDataPart(part: {
  type: `data-${string}`;
  data: unknown;
}): TextPart | undefined {
  return isMemoryPart(part)
    ? { type: "text", text: part.data.text }
    : undefined;
}

/**
 * Stored messages -> the `ModelMessage[]` a chat turn starts from: after
 * `compaction` (the branch's latest summary), its block and the messages it
 * does not cover (`afterCompaction`).
 */
export async function toModelHistory(
  messages: readonly ChatUIMessage[],
  {
    continuing = false,
    compaction = null,
  }: { continuing?: boolean; compaction?: CompactionBlock | null } = {},
): Promise<ModelMessage[]> {
  const kept = afterCompaction(messages, compaction);
  const converted = await convertToModelMessages(
    cleanHistory(kept, { continuing }),
    { ignoreIncompleteToolCalls: true, convertDataPart },
  );
  return compaction && kept.length < messages.length
    ? [compactionMessage(compaction), ...converted]
    : converted;
}

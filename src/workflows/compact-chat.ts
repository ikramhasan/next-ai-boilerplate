import type { ModelMessage } from "ai";
import { createHook, getWorkflowMetadata } from "workflow";
import {
  finishCompaction,
  summarizeChat,
} from "@/lib/ai/chat/compact-now-steps";
import { type ChatControl, chatHookToken } from "@/lib/ai/chat/control";
import { STOP_REASON } from "@/lib/ai/chat/errors";
import type { ChatModelSpec } from "@/lib/ai/chat/model";
import type { Effort } from "@/lib/ai/models";
import type { ChatToolFeatures } from "@/lib/ai/tools/schemas";

/*
 * "Compact now", as a durable workflow: one summary of the conversation, no
 * answer. Started only by `startCompaction` (src/lib/ai/chat/compact-now.ts),
 * which decides everything, with the chat's hook token: an answer and a
 * summary never run side by side, and the hook is the stop channel.
 */

export interface CompactChatInput {
  chatId: string;
  /** The chat's latest answer: the summary covers everything through it. */
  messageId: string;
  /** The history the model reads now, that answer included. */
  messages: ModelMessage[];
  model: ChatModelSpec;
  effort: Effort;
  connections: boolean;
  memory: boolean;
  /** Absent in runs from before it existed: off. */
  servers?: boolean;
  /** `TurnCompaction.warmCache`. */
  warmCache: boolean;
}

export async function compactChat(input: CompactChatInput) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  const control = createHook<ChatControl>({
    token: chatHookToken(input.chatId),
  });
  const abort = new AbortController();
  const features: ChatToolFeatures = {
    connections: input.connections,
    memory: input.memory,
    servers: input.servers === true,
  };

  const summarizing = summarizeChat({
    chatId: input.chatId,
    messageId: input.messageId,
    messages: input.messages,
    spec: input.model,
    features,
    effort: input.effort,
    warmCache: input.warmCache,
    abortSignal: abort.signal,
  }).then(
    () => "ended" as const,
    // Out of retries: the chat must be freed all the same.
    () => "ended" as const,
  );
  const first = await Promise.race([
    summarizing,
    control.then((message) =>
      message.type === "stop" && message.runId === workflowRunId
        ? ("stop" as const)
        : summarizing,
    ),
  ]);
  if (first === "stop") {
    abort.abort(STOP_REASON);
    // The call is cut off (and charged for what it used) before the end.
    await summarizing;
  }
  await finishCompaction({
    chatId: input.chatId,
    messageId: input.messageId,
    features,
    stopped: first === "stop",
  });
}

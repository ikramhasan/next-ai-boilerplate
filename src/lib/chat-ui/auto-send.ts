import {
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";

/*
 * When `useChat` sends the last assistant message back by itself: once the
 * user has answered everything it waits for (approvals, questions).
 *
 * Questions are sent only from a message the server says is waiting for
 * answers (`awaiting-input`). The SDK's own "tool calls complete" check
 * would also fire after an ordinary turn that ended on a tool result (a
 * failed or step-capped run) and resend it in a loop.
 */

type Part = ChatUIMessage["parts"][number];

const QUESTION = `tool-${ASK_USER_TOOL}`;

function questionsAnswered(message: ChatUIMessage): boolean {
  const status = message.metadata?.status;
  if (status !== "awaiting-input") {
    return false;
  }
  const tools = message.parts.filter((part: Part) => isToolUIPart(part));
  const questions = tools.filter((part) => part.type === QUESTION);
  return (
    questions.length > 0 &&
    questions.every((part) => part.state === "output-available") &&
    !tools.some((part) => part.state === "approval-requested")
  );
}

export function readyToContinue({
  messages,
}: {
  messages: ChatUIMessage[];
}): boolean {
  const last = messages.at(-1);
  if (last?.role !== "assistant") {
    return false;
  }
  return (
    questionsAnswered(last) ||
    lastAssistantMessageIsCompleteWithApprovalResponses({ messages })
  );
}

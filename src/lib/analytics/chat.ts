import "server-only";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { analyticsClient, track } from "./server";

/* What starting a chat turn tells analytics: settings and counts only. */

export function reportMessage(
  userId: string,
  turn: {
    trigger: string;
    model: string;
    effort: string;
    firstMessage: boolean;
    userMessage: ChatUIMessage | null | undefined;
    connections: boolean;
    memory: boolean;
    compacted: boolean;
  },
): void {
  track(userId, "message_sent", {
    trigger: turn.trigger,
    model: turn.model,
    effort: turn.effort,
    first_message: turn.firstMessage,
    attachments:
      turn.userMessage?.parts.filter((part) => part.type === "file").length ??
      0,
    connections: turn.connections,
    memory: turn.memory,
    compacted: turn.compacted,
  });
}

/** A turn that was refused (no credits, a limit): its code, once known. */
export function reportRefusal(userId: string, response: Response): void {
  if (response.ok || !analyticsClient()) {
    return;
  }
  response
    .clone()
    .json()
    .then((body: { error?: { code?: unknown } }) => {
      const code = body.error?.code;
      track(userId, "turn_refused", {
        reason: typeof code === "string" ? code : String(response.status),
      });
    })
    .catch(() => undefined);
}

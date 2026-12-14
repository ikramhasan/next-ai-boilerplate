import type { ApprovalAnswer } from "./request";
import type { ChatUIMessage } from "./types";

/*
 * Apply the user's approval answers to the stored message that asked for
 * them. Only the answers come from the client; the parts, tool inputs and
 * signatures are the stored ones. Pure.
 */

/** A stored message with the user's answers applied. */
export interface Applied {
  message: ChatUIMessage;
  /** Requests this answered. */
  answered: number;
  /** Requests still waiting for an answer. */
  pending: number;
}

/**
 * The stored message with the answers applied, or null when an answer
 * matches no approval request of the message.
 */
export function applyApprovals(
  stored: ChatUIMessage,
  answers: readonly ApprovalAnswer[],
): Applied | null {
  const byApproval = new Map(
    answers.map((answer) => [answer.approvalId, answer]),
  );
  let answered = 0;
  let pending = 0;
  const parts = stored.parts.map((part) => {
    const loose = part as { state?: string; approval?: { id?: string } };
    if (loose.state !== "approval-requested") {
      return part;
    }
    const answer = byApproval.get(loose.approval?.id ?? "");
    if (!answer) {
      pending++;
      return part;
    }
    answered++;
    return {
      ...part,
      state: "approval-responded",
      approval: {
        ...loose.approval,
        approved: answer.approved,
        ...(answer.reason === undefined ? {} : { reason: answer.reason }),
      },
    } as ChatUIMessage["parts"][number];
  });
  if (answered !== answers.length) {
    return null;
  }
  return { message: { ...stored, parts }, answered, pending };
}

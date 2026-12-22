"use client";

import { createContext, type ReactNode, use, useState } from "react";
import { type ChatUIMessage, cutShortOf } from "@/lib/ai/chat/types";
import { ASK_USER_TOOL, type AskUserOutput } from "@/lib/ai/tools/schemas";
import { ApprovalRequest } from "./approval-part";
import {
  ConnectTray,
  connectTrayShows,
  type MessageConnections,
  useMessageConnections,
} from "./connect-card";
import { CutShortTray } from "./cut-short-tray";
import {
  QuestionTray,
  questionsWaiting,
  type TypedAnswer,
} from "./question-part";
import type { ToolPartData } from "./tool-part";

/*
 * The composer's tray: what the chat's latest answer waits for from the
 * user sits on the composer, where the user's attention already is. One
 * thing at a time, in this order:
 *
 * 1. An approval the answer waits for (`approval-requested`): the request
 *    with Decline and Approve (`ApprovalRequest`).
 * 2. Questions it waits for (`askUser`): the questionnaire, one question at
 *    a time. A question that takes a typed answer takes it from the
 *    composer (`typed`).
 * 3. Apps it asked the user to connect, then "Continue" once they are
 *    (`ConnectTray`). The user may put this one away; the message's
 *    waiting line brings it back.
 * 4. An answer that ended before it was finished (`cutShortOf`): why, and
 *    "Continue" (`CutShortTray`). Once the conversation goes on, the
 *    message says it instead.
 *
 * The message itself shows one waiting line where the answer stopped
 * (`message-body.tsx`), and the settled row once answered. Only the
 * owner's chat has a tray: read-only views have no composer.
 */

function isToolPart(part: { type: string }): part is ToolPartData {
  return part.type.startsWith("tool-") || part.type === "dynamic-tool";
}

/** The request or questions the latest answer waits for, if any. */
function waitingPartOf(
  message: ChatUIMessage | undefined,
  busy: boolean,
): { kind: "approval" | "questions"; part: ToolPartData } | null {
  if (message?.role !== "assistant" || busy) {
    return null;
  }
  const status = message.metadata?.status;
  const tools = (message.parts as readonly { type: string }[]).filter(
    isToolPart,
  );
  if (status === "awaiting-approval") {
    const part = tools.find(
      (tool) => tool.state === "approval-requested" && tool.approval?.id,
    );
    if (part) {
      return { kind: "approval", part };
    }
  }
  if (status === "awaiting-input") {
    const part = tools.find(
      (tool) => tool.type === `tool-${ASK_USER_TOOL}` && questionsWaiting(tool),
    );
    if (part) {
      return { kind: "questions", part };
    }
  }
  return null;
}

/**
 * An answer that ended with nothing waiting for the user (a new message
 * would decline that): the conversation may go on from it.
 */
function hasEnded(assistant: ChatUIMessage | undefined): boolean {
  const status = assistant?.metadata?.status;
  return (
    status !== undefined &&
    status !== "awaiting-input" &&
    status !== "awaiting-approval"
  );
}

/** Why the latest answer was cut short, when the tray is free to say it. */
function cutShortToOffer(assistant: ChatUIMessage | undefined, free: boolean) {
  return free ? cutShortOf(assistant?.metadata) : null;
}

/** What the latest answer's message reads of the tray. */
export interface ChatTrayValue {
  /** The message whose apps the tray holds. */
  messageId: string | null;
  connections: MessageConnections | null;
  /** The tray says the answer was cut short: the message need not. */
  cutShort: boolean;
  /** The user put the Connect tray away: the waiting line brings it back. */
  onReopen: (() => void) | undefined;
}

const ChatTrayContext = createContext<ChatTrayValue | null>(null);

/** The tray as the message sees it (null in read-only views and stories). */
export function useChatTray(): ChatTrayValue | null {
  return use(ChatTrayContext);
}

export function ChatTrayProvider({
  value,
  children,
}: {
  /** Null: no tray here (another message's row). */
  value: ChatTrayValue | null;
  children: ReactNode;
}) {
  return <ChatTrayContext value={value}>{children}</ChatTrayContext>;
}

/**
 * The tray for the chat's latest message: its content for the composer,
 * where the composer's text goes (`typed`), and what the message reads.
 */
export function useChatTrayState({
  last,
  busy,
  onApproval,
  onAnswer,
  onContinue,
  sendBlocked = false,
  takeDraft,
}: {
  last: ChatUIMessage | undefined;
  busy: boolean;
  onApproval: (approvalId: string, approved: boolean) => void;
  onAnswer: (toolCallId: string, output: AskUserOutput) => void;
  onContinue: (text: string) => void;
  /** Nothing can be sent now (offline). */
  sendBlocked?: boolean;
  /** The composer's text, taken (cleared), when it can be an answer. */
  takeDraft: () => string | null;
}): { tray: ReactNode; typed: TypedAnswer | null; value: ChatTrayValue } {
  const [typed, setTyped] = useState<TypedAnswer | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const assistant = last?.role === "assistant" ? last : undefined;
  const connections = useMessageConnections(assistant?.parts ?? [], {
    enabled: assistant !== undefined,
  });
  const waiting = waitingPartOf(assistant, busy);
  const canContinue = !busy && hasEnded(assistant);
  const connectShown =
    assistant !== undefined &&
    !busy &&
    dismissed !== assistant.id &&
    connectTrayShows(connections, canContinue);

  // The last in line: anything else the answer waits for comes first.
  const cutShort = cutShortToOffer(assistant, canContinue && !connectShown);

  let tray: ReactNode = null;
  if (waiting?.kind === "approval") {
    tray = (
      <ApprovalRequest
        key={waiting.part.toolCallId}
        part={waiting.part}
        disabled={busy}
        onApproval={onApproval}
      />
    );
  } else if (waiting?.kind === "questions") {
    tray = (
      <QuestionTray
        part={waiting.part}
        disabled={busy}
        onAnswer={onAnswer}
        onTyped={setTyped}
        takeTyped={takeDraft}
      />
    );
  } else if (connectShown && assistant) {
    tray = (
      <ConnectTray
        {...connections}
        canContinue={canContinue}
        onContinue={onContinue}
        onDismiss={() => setDismissed(assistant.id)}
      />
    );
  } else if (cutShort) {
    tray = (
      <CutShortTray
        reason={cutShort}
        disabled={sendBlocked}
        onContinue={onContinue}
      />
    );
  }

  return {
    tray,
    typed: waiting?.kind === "questions" ? typed : null,
    value: {
      messageId: assistant?.id ?? null,
      connections: assistant ? connections : null,
      cutShort: cutShort !== null,
      onReopen:
        assistant && dismissed === assistant.id
          ? () => setDismissed(null)
          : undefined,
    },
  };
}

"use client";

import { createContext, type ReactNode, use, useState } from "react";
import { type ChatUIMessage, cutShortOf } from "@/lib/ai/chat/types";
import { ASK_USER_TOOL, type AskUserOutput } from "@/lib/ai/tools/schemas";
import { answerServerAction } from "@/lib/mcp/actions";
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
import { ServerRequestTray } from "./server-request";
import { ServerSignInTray, serversToSignIn } from "./server-sign-in-tray";
import type { ToolPartData } from "./tool-part";
import { useNamedServers } from "./use-named-servers";
import { type ServerCalls, useServerCalls } from "./use-server-calls";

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
 * 4. A server of the user's own that wants them to sign in, then
 *    "Continue" once they have (`ServerSignInTray`).
 * 5. An answer that ended before it was finished (`cutShortOf`): why, and
 *    "Continue" (`CutShortTray`). Once the conversation goes on, the
 *    message says it instead.
 *
 * While the answer is still being written, a server it calls may ask the
 * user something (`ServerRequestTray`): the call waits for it.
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
 * Whether the answer being written has a call to a server that is not over.
 * Any state before its output counts: after a reload, a call the user
 * approved still reads as it was stored, `approval-requested`.
 */
function callsServer(message: ChatUIMessage | undefined, busy: boolean) {
  return (
    busy &&
    message !== undefined &&
    (message.parts as readonly { type: string }[]).some(
      (part) =>
        isToolPart(part) &&
        part.type === "tool-callServerTool" &&
        !part.state.startsWith("output-"),
    )
  );
}

/** What a server asks the user now, for the tray. */
function serverRequestTray({ calls, refresh }: ServerCalls): ReactNode {
  const call = calls.find((entry) => entry.requests.length > 0);
  const request = call?.requests[0];
  if (!(call && request)) {
    return null;
  }
  return (
    <ServerRequestTray
      key={`${call.toolCallId}:${request.key}:${request.message}`}
      server={call.server}
      request={request}
      onAnswer={async (action, content = {}) => {
        const result = await answerServerAction({
          toolCallId: call.toolCallId,
          key: request.key,
          action,
          content,
        });
        refresh();
        return result.ok ? null : result.error;
      }}
    />
  );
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
  /** How far a server is with each running call, in percent. */
  progress: ReadonlyMap<string, number>;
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

/** The server the ended answer wants the user to sign in at, if any. */
function useServerToSignIn(
  assistant: ChatUIMessage | undefined,
  canContinue: boolean,
) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const servers = useNamedServers(
    canContinue && dismissed !== assistant?.id
      ? serversToSignIn(assistant)
      : [],
  );
  return {
    // One at a time, those that still wait first.
    server: servers.find((entry) => entry.status !== "ready") ?? servers[0],
    dismiss: () => setDismissed(assistant?.id ?? null),
  };
}

/** What the message reads of the user having put the Connect tray away. */
function reopenOf(
  assistant: ChatUIMessage | undefined,
  dismissed: string | null,
  reopen: () => void,
) {
  return assistant && dismissed === assistant.id ? reopen : undefined;
}

const progressOf = ({ calls }: ServerCalls): ReadonlyMap<string, number> =>
  new Map(
    calls.flatMap(({ toolCallId, percent }) =>
      percent === null ? [] : [[toolCallId, percent]],
    ),
  );

/**
 * The tray for the chat's latest message: its content for the composer,
 * where the composer's text goes (`typed`), and what the message reads.
 */
export function useChatTrayState({
  chatId,
  last,
  busy,
  onApproval,
  onAnswer,
  onContinue,
  sendBlocked = false,
  takeDraft,
}: {
  chatId: string | null;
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

  const serverCalls = useServerCalls(chatId, callsServer(assistant, busy));
  const signIn = useServerToSignIn(assistant, canContinue);

  // The last in line: anything else the answer waits for comes first.
  const cutShort = cutShortToOffer(
    assistant,
    canContinue && !connectShown && !signIn.server,
  );

  let tray: ReactNode = serverRequestTray(serverCalls);
  if (tray) {
    // The answer is not over: nothing else can wait yet.
  } else if (waiting?.kind === "approval") {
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
  } else if (signIn.server) {
    tray = (
      <ServerSignInTray
        server={signIn.server}
        onContinue={onContinue}
        onDismiss={signIn.dismiss}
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
      progress: progressOf(serverCalls),
      onReopen: reopenOf(assistant, dismissed, () => setDismissed(null)),
    },
  };
}

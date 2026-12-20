"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Loader } from "@/components/ui/loader";
import { Markdown } from "@/components/ui/markdown";
import { Message, MessageContent } from "@/components/ui/message";
import { TextShimmer } from "@/components/ui/text-shimmer";
import type {
  ChatUIMessagePart,
  SharedMessageMetadata,
} from "@/lib/ai/chat/types";
import { ASK_USER_TOOL, type AskUserOutput } from "@/lib/ai/tools/schemas";
import type { SharedChatMessagePart } from "@/lib/sharing/types";
import { ActivityBlock, type ActivityItem } from "./activity-block";
import { ApprovalPart } from "./approval-part";
import { useChatAudience } from "./chat-audience";
import {
  ConnectCard,
  ConnectContinue,
  type MessageConnections,
  useMessageConnections,
} from "./connect-card";
import { MANAGE_CONNECTIONS_TOOL } from "./connect-card-state";
import { type FilePartData, FileParts } from "./message-parts";
import { QuestionPart } from "./question-part";
import { ToolPart, type ToolPartData } from "./tool-part";
import {
  isBackgroundTool,
  presentationOf,
  toolNameOf,
  wentThroughApproval,
} from "./tool-presentation";

/*
 * The body of a message: its parts in order (the activity block, text,
 * foreground tools, attachments) and the user's bubble. Shared by the
 * owner's chat and an admin's read-only view (`chat-message.tsx`, which
 * adds the footer, notices and run details) and a shared chat's read-only
 * page (`src/components/share/`), so all of them render a message the same
 * way. Nothing here reaches usage, run details or any admin piece.
 *
 * Takes either message shape: the owner's `ChatUIMessage` or a shared
 * chat's `SharedChatMessage` (narrower tool outputs and metadata).
 *
 * `readOnly` is the one switch for "nobody here can act" (an admin, a
 * viewer of a share): no handlers, "the user" wording, waiting states
 * without controls, no live connection status. The audience
 * (`ChatAudienceProvider`) only picks the tools' wording for a share's
 * projected data.
 */

type RenderablePart = ChatUIMessagePart | SharedChatMessagePart;

/** What the body reads of a message; both message types fit it. */
export interface RenderableMessage {
  id: string;
  role: "system" | "user" | "assistant";
  parts: readonly RenderablePart[];
  metadata?: SharedMessageMetadata;
}

function isToolPart(
  part: RenderablePart,
): part is RenderablePart & ToolPartData {
  return part.type.startsWith("tool-") || part.type === "dynamic-tool";
}

/** The message's text parts, joined: what "Copy" copies. */
export function textOf(message: RenderableMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function hasVisibleContent(message: RenderableMessage): boolean {
  return message.parts.some(
    (part) =>
      (part.type === "text" && part.text.trim().length > 0) ||
      (part.type === "reasoning" && part.text.trim().length > 0) ||
      isToolPart(part) ||
      part.type === "file",
  );
}

function filesOf(message: RenderableMessage): FilePartData[] {
  return message.parts.filter(
    (part): part is RenderablePart & FilePartData => part.type === "file",
  );
}

/** Before the first token: the same row the reasoning trigger will use. */
export function ThinkingIndicator() {
  const t = useTranslations("chat.message");
  return (
    <div
      data-slot="thinking-indicator"
      className="flex h-8 items-center gap-2 text-sm font-medium text-muted-foreground"
    >
      <Loader variant="grid" size="sm" aria-hidden="true" />
      <TextShimmer>{t("thinking")}</TextShimmer>
    </div>
  );
}

/** Reasoning and background tools fold into the message's activity block. */
function isActivity(part: RenderablePart): boolean {
  return (
    part.type === "reasoning" || (isToolPart(part) && isBackgroundTool(part))
  );
}

export interface AssistantPartsProps {
  message: RenderableMessage;
  /** This message is being written right now. */
  streaming: boolean;
  /** Only the chat's latest turn can still be answered. */
  isLast: boolean;
  onApproval?: (approvalId: string, approved: boolean) => void;
  /** Answer the message's `askUser` questions. */
  onAnswer?: (toolCallId: string, output: AskUserOutput) => void;
  /** Approval buttons and answers wait while another request runs. */
  busy?: boolean;
  /**
   * Someone else reads this chat (no handlers): the wording speaks of "the
   * user", and a question or approval still waiting on the latest turn
   * says so instead of showing controls.
   */
  readOnly?: boolean;
  /**
   * Send a message for the user through the chat's normal send path
   * ("Continue" after connecting an app). Absent where nothing can be sent.
   */
  onSend?: (text: string) => void;
}

/** A part shown in the message itself (text and foreground tools). */
function AssistantPart({
  part,
  animating,
  onApproval,
  onAnswer,
  waiting,
  busy,
  readOnly,
  live,
  streaming,
}: {
  part: RenderablePart;
  /** The message is being written. */
  streaming: boolean;
  /** The text part the caret follows. */
  animating: boolean;
  onApproval?: AssistantPartsProps["onApproval"];
  onAnswer?: AssistantPartsProps["onAnswer"];
  /** The message waits for the user's answers or approval. */
  waiting: boolean;
  busy?: boolean;
  readOnly?: boolean;
  /** Today's status of the message's apps (see `ConnectCard`). */
  live: MessageConnections["live"];
}) {
  const audience = useChatAudience();
  if (part.type === "text") {
    return part.text ? (
      <Markdown
        isAnimating={animating}
        caret={animating ? "circle" : undefined}
      >
        {part.text}
      </Markdown>
    ) : null;
  }
  if (isToolPart(part) && part.type === `tool-${ASK_USER_TOOL}`) {
    return (
      <QuestionPart
        part={part}
        waiting={waiting}
        disabled={busy}
        onAnswer={onAnswer}
        readOnly={readOnly}
      />
    );
  }
  if (isToolPart(part) && part.type === `tool-${MANAGE_CONNECTIONS_TOOL}`) {
    return (
      <ConnectCard
        part={part}
        streaming={streaming}
        live={live}
        readOnly={readOnly}
      />
    );
  }
  // An approval tool's call is its approval card when it asked (or while
  // its input streams, before that is known); one that ran without asking
  // (the `bypass` mode) is an ordinary card saying what it did.
  if (
    isToolPart(part) &&
    presentationOf(toolNameOf(part), audience).approval &&
    (wentThroughApproval(part) || part.state === "input-streaming")
  ) {
    return (
      <ApprovalPart
        part={part}
        waiting={waiting}
        disabled={busy}
        onApproval={onApproval}
        readOnly={readOnly}
      />
    );
  }
  if (isToolPart(part)) {
    return <ToolPart part={part} readOnly={readOnly} />;
  }
  // Files render together below; unknown parts render nothing.
  return null;
}

/**
 * The answer's reasoning and background tool calls, in order, with the
 * server's reasoning durations (recorded per reasoning part, in order).
 */
function activityOf(
  message: RenderableMessage,
  streaming: boolean,
): ActivityItem[] {
  const recorded = message.metadata?.reasoningMs ?? [];
  let reasoningIndex = 0;
  const items: ActivityItem[] = [];
  for (const [index, part] of message.parts.entries()) {
    if (part.type === "reasoning") {
      items.push({
        kind: "reasoning",
        key: `${message.id}:${index}`,
        text: part.text,
        streaming: streaming && part.state === "streaming",
        recordedMs: recorded[reasoningIndex],
      });
      reasoningIndex++;
    } else if (isToolPart(part) && isBackgroundTool(part)) {
      items.push({ kind: "tool", key: part.toolCallId, part });
    }
  }
  return items;
}

/** An assistant message's parts: the activity block, the parts, the files. */
export function AssistantParts({
  message,
  streaming,
  isLast,
  onApproval,
  onAnswer,
  busy,
  readOnly,
  onSend,
}: AssistantPartsProps) {
  // Only the chat's latest turn can still be answered.
  const status = message.metadata?.status;
  const waiting =
    isLast &&
    !streaming &&
    (status === "awaiting-input" || status === "awaiting-approval");
  // A finished latest answer, with nothing running and nothing waiting for
  // an answer (a new message would decline that).
  const canContinue =
    isLast && !streaming && !busy && !waiting && status !== undefined;
  const connect = useMessageConnections(message.parts, {
    enabled: !readOnly,
  });
  const lastTextIndex = message.parts.findLastIndex(
    (part) => part.type === "text",
  );
  const files = filesOf(message);
  const activity = activityOf(message, streaming);
  const shown = activity.some(
    (item) => item.kind === "tool" || item.text.trim().length > 0,
  );
  // The model works in the block while its latest part is reasoning or a
  // background tool.
  const latest = message.parts.findLast((part) => part.type !== "step-start");
  return (
    <>
      {shown ? (
        <ActivityBlock
          items={activity}
          active={streaming && latest !== undefined && isActivity(latest)}
          stopped={message.metadata?.status === "stopped"}
        />
      ) : null}
      {message.parts.map((part, index) =>
        isActivity(part) ? null : (
          <AssistantPart
            key={isToolPart(part) ? part.toolCallId : `${message.id}:${index}`}
            part={part}
            animating={streaming && index === lastTextIndex}
            onApproval={onApproval}
            onAnswer={onAnswer}
            waiting={waiting}
            busy={busy}
            readOnly={readOnly}
            live={connect.live}
            streaming={streaming}
          />
        ),
      )}
      {files.length > 0 ? <FileParts files={files} /> : null}
      {readOnly ? null : (
        <ConnectContinue
          connections={connect.connections}
          statuses={connect.live.statuses}
          canContinue={canContinue}
          onContinue={onSend}
        />
      )}
    </>
  );
}

export function UserMessage({
  message,
  editor,
  footer,
}: {
  message: RenderableMessage;
  /** Replaces the bubble while the message is being edited. */
  editor?: ReactNode;
  /** Under the bubble: the owner's actions and versions. */
  footer?: ReactNode;
}) {
  const text = textOf(message);
  const files = filesOf(message);
  return (
    <Message align="end" data-role="user">
      <MessageContent className="items-end">
        {files.length > 0 ? <FileParts files={files} /> : null}
        {editor ??
          (text ? (
            <Bubble align="end" className="max-w-[min(85%,36rem)]">
              <BubbleContent className="whitespace-pre-wrap">
                {text}
              </BubbleContent>
            </Bubble>
          ) : null)}
        {editor ? null : footer}
      </MessageContent>
    </Message>
  );
}

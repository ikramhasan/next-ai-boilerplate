"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import { Loader } from "@/components/ui/loader";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import { MessageTime } from "@/components/ui/message-time";
import { TextShimmer } from "@/components/ui/text-shimmer";
import type {
  ChatUIMessagePart,
  SharedMessageMetadata,
} from "@/lib/ai/chat/types";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { messageSegments } from "@/lib/chat-ui/reply-format";
import type { SharedChatMessagePart } from "@/lib/sharing/types";
import { ActivityBlock, type ActivityItem } from "./activity-block";
import { AnswerMarkdown } from "./answer-markdown";
import { ApprovalPart } from "./approval-part";
import { useChatAudience } from "./chat-audience";
import { useChatTray } from "./chat-tray";
import {
  ConnectCard,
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
 * The body of a message: its parts in the order the model sent them, and
 * the user's bubble. Reasoning and background tool calls between two
 * things the model said become one row where they happened (`activity-
 * block.tsx`); text, foreground tools and attachments stay as they are.
 * Nothing is reordered, whatever the model. Shared by the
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

// While an answer streams, each new word sharpens in from a light blur,
// 40 ms after the one before (Streamdown's default stagger). Only while
// `isAnimating`: a finished or read-only message renders plain text, and
// reduced motion falls back to a fade (`streamdown/styles.css`).
const STREAMING_ANIMATION = {
  animation: "blurIn",
  duration: 250,
  easing: "ease-out",
} as const;

/** What the body reads of a message; both message types fit it. */
export interface RenderableMessage {
  id: string;
  role: "system" | "user" | "assistant";
  parts: readonly RenderablePart[];
  /** A shared chat's viewers get no time (`sharedMetadata`). */
  metadata?: SharedMessageMetadata & { sentAt?: number };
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
/**
 * The wait before an answer shows anything: "Thinking", or "Summarizing
 * earlier messages" while the turn compacts the conversation first.
 */
export function ThinkingIndicator({
  compacting = false,
}: {
  compacting?: boolean;
}) {
  const t = useTranslations("chat.message");
  return (
    <div
      data-slot="thinking-indicator"
      data-compacting={compacting || undefined}
      className="flex h-8 items-center gap-2 text-sm font-medium text-muted-foreground"
    >
      <Loader variant="grid" size="sm" aria-hidden="true" />
      <TextShimmer>{compacting ? t("compacting") : t("thinking")}</TextShimmer>
    </div>
  );
}

/** Reasoning and background tools fold into the activity rows. */
function isActivity(part: RenderablePart): boolean {
  return (
    part.type === "reasoning" || (isToolPart(part) && isBackgroundTool(part))
  );
}

/**
 * A part that shows nothing where it stands: it neither ends a run of
 * activity nor starts one (step boundaries, empty text, files, which show
 * together at the end, sources and data).
 */
function isTransparent(part: RenderablePart): boolean {
  if (part.type === "text") {
    return part.text.trim().length === 0;
  }
  return !(isToolPart(part) || part.type === "reasoning");
}

type Block =
  | { kind: "activity"; key: string; indices: number[] }
  | { kind: "part"; key: string; index: number };

/**
 * The message cut into what it shows, in order: runs of activity, and the
 * parts between them.
 */
function blocksOf(message: RenderableMessage): Block[] {
  const blocks: Block[] = [];
  let run: Extract<Block, { kind: "activity" }> | null = null;
  for (const [index, part] of message.parts.entries()) {
    if (isActivity(part)) {
      if (!run) {
        run = {
          kind: "activity",
          key: `${message.id}:run:${index}`,
          indices: [],
        };
        blocks.push(run);
      }
      run.indices.push(index);
    } else if (!isTransparent(part)) {
      run = null;
      blocks.push({
        kind: "part",
        key: isToolPart(part) ? part.toolCallId : `${message.id}:${index}`,
        index,
      });
    }
  }
  return blocks;
}

export interface AssistantPartsProps {
  message: RenderableMessage;
  /** This message is being written right now. */
  streaming: boolean;
  /** Only the chat's latest turn can still be answered. */
  isLast: boolean;
  /**
   * Someone else reads this chat (no handlers): the wording speaks of "the
   * user", and a question or approval still waiting on the latest turn
   * says so.
   */
  readOnly?: boolean;
}

/** A part shown in the message itself (text and foreground tools). */
function AssistantPart({
  part,
  animating,
  waiting,
  readOnly,
  live,
  streaming,
  trayed,
  onReopen,
}: {
  part: RenderablePart;
  /** The message is being written. */
  streaming: boolean;
  /** The text part the caret follows. */
  animating: boolean;
  /** The message waits for the user's answers or approval. */
  waiting: boolean;
  readOnly?: boolean;
  /** Today's status of the message's apps (see `ConnectCard`). */
  live: MessageConnections["live"];
  /** Its apps wait in the composer's tray. */
  trayed: boolean;
  onReopen?: () => void;
}) {
  const audience = useChatAudience();
  if (part.type === "text") {
    return part.text ? (
      <AnswerMarkdown
        data-quotable="markdown"
        isAnimating={animating}
        animated={STREAMING_ANIMATION}
        caret={animating ? "circle" : undefined}
      >
        {part.text}
      </AnswerMarkdown>
    ) : null;
  }
  if (isToolPart(part) && part.type === `tool-${ASK_USER_TOOL}`) {
    return (
      <QuestionPart
        part={part}
        waiting={waiting}
        streaming={streaming}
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
        trayed={trayed}
        onReopen={onReopen}
      />
    );
  }
  // An approval tool's call is an approval when it asked (or while its
  // input streams, before that is known); one that ran without asking
  // (the `bypass` mode) is an ordinary row saying what it did.
  if (
    isToolPart(part) &&
    presentationOf(toolNameOf(part), audience).approval &&
    (wentThroughApproval(part) || part.state === "input-streaming")
  ) {
    return (
      <ApprovalPart
        part={part}
        waiting={waiting}
        streaming={streaming}
        readOnly={readOnly}
      />
    );
  }
  if (isToolPart(part)) {
    return <ToolPart part={part} readOnly={readOnly} />;
  }
  return null;
}

/** A run's reasoning and background calls, with the server's durations. */
function activityOf(
  message: RenderableMessage,
  indices: readonly number[],
  streaming: boolean,
  reasoningIndexOf: ReadonlyMap<number, number>,
): ActivityItem[] {
  const recorded = message.metadata?.reasoningMs ?? [];
  return indices.flatMap((index): ActivityItem[] => {
    const part = message.parts[index];
    if (part?.type === "reasoning") {
      return [
        {
          kind: "reasoning",
          key: `${message.id}:${index}`,
          text: part.text,
          streaming: streaming && part.state === "streaming",
          recordedMs: recorded[reasoningIndexOf.get(index) ?? -1],
        },
      ];
    }
    return part && isToolPart(part)
      ? [{ kind: "tool", key: part.toolCallId, part }]
      : [];
  });
}

/** An assistant message's parts, in order, then its files. */
export function AssistantParts({
  message,
  streaming,
  isLast,
  readOnly,
}: AssistantPartsProps) {
  // Only the chat's latest turn can still be answered.
  const status = message.metadata?.status;
  const waiting =
    isLast &&
    !streaming &&
    (status === "awaiting-input" || status === "awaiting-approval");
  // The latest answer's apps are the tray's: one status read for both.
  const tray = useChatTray();
  const trayed = !readOnly && tray?.messageId === message.id;
  const own = useMessageConnections(message.parts, {
    enabled: !(readOnly || trayed),
  });
  const connect = trayed && tray?.connections ? tray.connections : own;
  const lastTextIndex = message.parts.findLastIndex(
    (part) => part.type === "text",
  );
  const files = filesOf(message);
  // Reasoning durations are recorded per reasoning part, in order.
  const reasoningIndexOf = new Map<number, number>();
  for (const [index, part] of message.parts.entries()) {
    if (part.type === "reasoning") {
      reasoningIndexOf.set(index, reasoningIndexOf.size);
    }
  }
  // The model works in the run that holds its latest part.
  const latest = message.parts.findLastIndex(
    (part) => part.type !== "step-start",
  );
  return (
    <>
      {blocksOf(message).map((block) => {
        if (block.kind === "activity") {
          const items = activityOf(
            message,
            block.indices,
            streaming,
            reasoningIndexOf,
          );
          const shown = items.some(
            (item) => item.kind === "tool" || item.text.trim().length > 0,
          );
          const active = streaming && block.indices.includes(latest);
          // Before anything shows, the message's own indicator says
          // "Thinking" (`ThinkingIndicator`): one is enough.
          return shown || (active && hasVisibleContent(message)) ? (
            <ActivityBlock key={block.key} items={items} active={active} />
          ) : null;
        }
        const part = message.parts[block.index];
        return part ? (
          <AssistantPart
            key={block.key}
            part={part}
            animating={streaming && block.index === lastTextIndex}
            waiting={waiting}
            readOnly={readOnly}
            live={connect.live}
            streaming={streaming}
            trayed={trayed}
            onReopen={tray?.onReopen}
          />
        ) : null;
      })}
      {files.length > 0 ? <FileParts files={files} /> : null}
    </>
  );
}

/**
 * A user's text as typed, except its quote lines: the passages it replies
 * to (`reply-format.ts`), or a quote the user typed.
 */
function UserText({ text }: { text: string }) {
  const segments = messageSegments(text);
  if (segments.every((segment) => segment.kind === "text")) {
    return text;
  }
  return segments.map((segment, index) =>
    segment.kind === "quote" ? (
      <blockquote
        // A sent message's segments never change.
        // biome-ignore lint/suspicious/noArrayIndexKey: positional
        key={index}
        dir="auto"
        className="mb-1 border-s-2 border-separator-tertiary ps-3 text-muted-foreground not-first:mt-4"
      >
        {segment.text}
      </blockquote>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: positional
      <div key={index} dir="auto">
        {segment.text}
      </div>
    ),
  );
}

export function UserMessage({
  message,
  editor,
  actions,
}: {
  message: RenderableMessage;
  /** In place of the text and the actions while the message is edited. */
  editor?: ReactNode;
  /** After "Copy": what the chat's owner can do, and the versions. */
  actions?: ReactNode;
}) {
  const text = textOf(message);
  const sentAt = message.metadata?.sentAt;
  const files = filesOf(message);
  return (
    <Message align="end" data-role="user">
      <MessageContent className="items-end">
        {files.length > 0 ? <FileParts files={files} /> : null}
        {editor}
        {text && !editor ? (
          <Bubble align="end" className="max-w-[min(85%,36rem)]">
            <BubbleContent
              data-quotable="text"
              className="text-base leading-relaxed whitespace-pre-wrap"
            >
              <UserText text={text} />
            </BubbleContent>
          </Bubble>
        ) : null}
        {!editor && (text || actions || sentAt !== undefined) ? (
          <MessageFooter className="min-h-8 px-0">
            <ChatMessageActions>
              {sentAt === undefined ? null : <MessageTime sentAt={sentAt} />}
              {text ? <ChatMessageCopyAction value={text} /> : null}
              {actions}
            </ChatMessageActions>
          </MessageFooter>
        ) : null}
      </MessageContent>
    </Message>
  );
}

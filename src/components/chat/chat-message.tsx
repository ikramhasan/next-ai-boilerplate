"use client";

import {
  ArrowRightLeftIcon,
  RefreshCwIcon,
  SparklesIcon,
  SquareIcon,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { BranchNavigator } from "@/components/ui/branch-navigator";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { buttonVariants } from "@/components/ui/button";
import {
  ChatError,
  ChatErrorActions,
  ChatErrorDescription,
  ChatErrorHeader,
  ChatErrorIcon,
  ChatErrorRetry,
  ChatErrorTitle,
} from "@/components/ui/chat-error";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  ChatNotice,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import { Loader } from "@/components/ui/loader";
import { Markdown } from "@/components/ui/markdown";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import { MessageCredits } from "@/components/ui/message-credits";
import {
  MessageUsage,
  MessageUsageContent,
  MessageUsageTrigger,
} from "@/components/ui/message-usage";
import {
  type RunData,
  RunInspector,
  RunInspectorContent,
  RunInspectorError,
  RunInspectorSteps,
  RunInspectorTrigger,
} from "@/components/ui/run-inspector";
import { Skeleton } from "@/components/ui/skeleton";
import { TextShimmer } from "@/components/ui/text-shimmer";
import {
  type ChatErrorInfo,
  type ChatUIMessage,
  isFullUsage,
} from "@/lib/ai/chat/types";
import { isModelId, MODELS } from "@/lib/ai/models";
import { ASK_USER_TOOL, type AskUserOutput } from "@/lib/ai/tools/schemas";
import { ActivityBlock, type ActivityItem } from "./activity-block";
import { ApprovalPart } from "./approval-part";
import { type FilePartData, FileParts } from "./message-parts";
import { QuestionPart } from "./question-part";
import { ToolPart, type ToolPartData } from "./tool-part";
import {
  isBackgroundTool,
  presentationOf,
  toolNameOf,
} from "./tool-presentation";

/*
 * One message of the conversation, from a `ChatUIMessage`: every part in
 * order through the design system, plus what the message's status adds
 * (an error with a retry, a "stopped" notice, a fallback notice) and the
 * footer (copy, regenerate, versions, run details, usage). Parts it does
 * not know render nothing.
 *
 * Presentational: everything it does goes through the callbacks, so the
 * storyboard can show any state from fixtures.
 */

function modelName(id: string | undefined): string {
  if (!id) {
    return "the model";
  }
  return isModelId(id) ? MODELS[id].name : id;
}

export interface BranchInfo {
  index: number;
  count: number;
  onIndexChange: (index: number) => void;
  pending?: boolean;
}

export interface AssistantMessageProps {
  message: ChatUIMessage;
  /** This message is being written right now. */
  streaming: boolean;
  /** Retries and regenerates only make sense on the latest answer. */
  isLast: boolean;
  branch?: BranchInfo;
  /** Answer again (a retry after an error is the same thing). */
  onRegenerate?: () => void;
  onApproval?: (approvalId: string, approved: boolean) => void;
  /** Answer the message's `askUser` questions. */
  onAnswer?: (toolCallId: string, output: AskUserOutput) => void;
  /** Loads the run inspector's data when it opens. */
  loadTrace?: () => Promise<RunData | null>;
  /** Approval buttons and retries wait while another request runs. */
  busy?: boolean;
}

type Part = ChatUIMessage["parts"][number];

function isToolPart(part: Part): part is Part & ToolPartData {
  return part.type.startsWith("tool-") || part.type === "dynamic-tool";
}

function textOf(message: ChatUIMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

function hasVisibleContent(message: ChatUIMessage): boolean {
  return message.parts.some(
    (part) =>
      (part.type === "text" && part.text.trim().length > 0) ||
      (part.type === "reasoning" && part.text.trim().length > 0) ||
      isToolPart(part) ||
      part.type === "file",
  );
}

/** Before the first token: the same row the reasoning trigger will use. */
function ThinkingIndicator() {
  return (
    <div
      data-slot="thinking-indicator"
      className="flex h-8 items-center gap-2 text-sm font-medium text-muted-foreground"
    >
      <Loader variant="grid" size="sm" aria-hidden="true" />
      <TextShimmer>Thinking</TextShimmer>
    </div>
  );
}

/** Reasoning and background tools fold into the message's activity block. */
function isActivity(part: Part): boolean {
  return (
    part.type === "reasoning" || (isToolPart(part) && isBackgroundTool(part))
  );
}

/** A part shown in the message itself (text and foreground tools). */
function AssistantPart({
  part,
  animating,
  onApproval,
  onAnswer,
  waiting,
  busy,
}: {
  part: Part;
  /** The text part the caret follows. */
  animating: boolean;
  onApproval?: AssistantMessageProps["onApproval"];
  onAnswer?: AssistantMessageProps["onAnswer"];
  /** The message waits for the user's answers or approval. */
  waiting: boolean;
  busy?: boolean;
}) {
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
      />
    );
  }
  if (isToolPart(part) && presentationOf(toolNameOf(part)).approval) {
    return (
      <ApprovalPart
        part={part}
        waiting={waiting}
        disabled={busy}
        onApproval={onApproval}
      />
    );
  }
  if (isToolPart(part)) {
    return <ToolPart part={part} />;
  }
  // Files render together below; unknown parts render nothing.
  return null;
}

/**
 * The answer's reasoning and background tool calls, in order, with the
 * server's reasoning durations (recorded per reasoning part, in order).
 */
function activityOf(
  message: ChatUIMessage,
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

function AssistantParts({
  message,
  streaming,
  isLast,
  onApproval,
  onAnswer,
  busy,
}: Pick<
  AssistantMessageProps,
  "message" | "streaming" | "isLast" | "onApproval" | "onAnswer" | "busy"
>) {
  // Only the chat's latest turn can still be answered.
  const status = message.metadata?.status;
  const waiting =
    isLast &&
    !streaming &&
    (status === "awaiting-input" || status === "awaiting-approval");
  const lastTextIndex = message.parts.findLastIndex(
    (part) => part.type === "text",
  );
  const files = message.parts.filter(
    (part): part is Part & FilePartData => part.type === "file",
  );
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
          />
        ),
      )}
      {files.length > 0 ? <FileParts files={files} /> : null}
    </>
  );
}

const ERROR_LINK = buttonVariants({
  variant: "ghost",
  size: "xs",
  className: "text-muted-foreground hover:text-foreground",
});

function errorAction(kind: ChatErrorInfo["kind"]): ReactNode {
  if (kind === "context-length") {
    return (
      <Link href="/" className={ERROR_LINK}>
        Start a new chat
      </Link>
    );
  }
  return null;
}

export function TurnError({
  error,
  onRetry,
  retryable = true,
  busy = false,
}: {
  error: ChatErrorInfo;
  onRetry?: () => void;
  retryable?: boolean;
  busy?: boolean;
}) {
  const canRetry =
    retryable &&
    onRetry !== undefined &&
    error.kind !== "spend-limit" &&
    error.kind !== "out-of-credits";
  return (
    <ChatError kind={error.kind} data-kind={error.kind}>
      <ChatErrorHeader>
        <ChatErrorIcon />
        <ChatErrorTitle />
        <ChatErrorDescription>{error.message}</ChatErrorDescription>
      </ChatErrorHeader>
      {canRetry || errorAction(error.kind) ? (
        <ChatErrorActions>
          {canRetry ? (
            <ChatErrorRetry
              retryAfter={error.retryAfter}
              pending={busy}
              onClick={onRetry}
            />
          ) : null}
          {errorAction(error.kind)}
        </ChatErrorActions>
      ) : null}
    </ChatError>
  );
}

function StatusNotices({ message }: { message: ChatUIMessage }) {
  const metadata = message.metadata;
  const usage = metadata?.usage;
  const fellBack =
    usage?.model &&
    usage.requestedModel &&
    usage.model !== usage.requestedModel;
  return (
    <>
      {fellBack ? (
        <ChatNotice data-notice="fallback">
          <ChatNoticeIcon>
            <ArrowRightLeftIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>
            Answered by {modelName(usage.model)} because{" "}
            {modelName(usage.requestedModel)} was unavailable.
          </ChatNoticeText>
        </ChatNotice>
      ) : null}
      {metadata?.status === "stopped" ? (
        <ChatNotice data-notice="stopped">
          <ChatNoticeIcon>
            <SquareIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>You stopped this response.</ChatNoticeText>
        </ChatNotice>
      ) : null}
    </>
  );
}

function RunDetails({
  loadTrace,
}: {
  loadTrace: () => Promise<RunData | null>;
}) {
  const [trace, setTrace] = useState<
    { state: "idle" | "loading" | "error" } | { state: "ready"; run: RunData }
  >({ state: "idle" });
  return (
    <RunInspector
      onOpenChange={(open) => {
        if (open && trace.state !== "ready" && trace.state !== "loading") {
          setTrace({ state: "loading" });
          loadTrace()
            .then((run) =>
              setTrace(run ? { state: "ready", run } : { state: "error" }),
            )
            .catch(() => setTrace({ state: "error" }));
        }
      }}
    >
      <RunInspectorTrigger />
      <RunInspectorContent>
        {trace.state === "ready" ? <RunInspectorSteps run={trace.run} /> : null}
        {trace.state === "loading" || trace.state === "idle" ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Skeleton className="h-15 rounded-xl" />
              <Skeleton className="h-15 rounded-xl" />
              <Skeleton className="h-15 rounded-xl" />
              <Skeleton className="h-15 rounded-xl" />
            </div>
            <Skeleton className="h-12 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
          </div>
        ) : null}
        {trace.state === "error" ? (
          <RunInspectorError>
            The details of this run couldn't be loaded.
          </RunInspectorError>
        ) : null}
      </RunInspectorContent>
    </RunInspector>
  );
}

/**
 * An admin's usage popover (tokens, cost, credits), or for everyone else
 * the answer's credits alone (the server sent nothing more).
 */
function FooterUsage({
  usage,
}: {
  usage: NonNullable<ChatUIMessage["metadata"]>["usage"];
}) {
  if (isFullUsage(usage)) {
    return (
      <MessageUsage
        usage={{
          ...usage,
          model: usage.model ? modelName(usage.model) : undefined,
          requestedModel: usage.requestedModel
            ? modelName(usage.requestedModel)
            : undefined,
        }}
      >
        <MessageUsageTrigger />
        <MessageUsageContent />
      </MessageUsage>
    );
  }
  if (usage?.creditMicros === undefined) {
    return null;
  }
  return <MessageCredits micros={usage.creditMicros} />;
}

function AssistantFooter({
  message,
  streaming,
  isLast,
  branch,
  onRegenerate,
  loadTrace,
  busy,
}: Omit<AssistantMessageProps, "onApproval" | "onAnswer">) {
  const text = textOf(message);
  return (
    <MessageFooter
      // Reserved while streaming so nothing moves when the actions appear.
      data-pending={streaming || undefined}
      inert={streaming}
      className="min-h-8 data-pending:invisible"
    >
      <ChatMessageActions>
        {branch ? (
          <BranchNavigator
            index={branch.index}
            count={branch.count}
            onIndexChange={branch.onIndexChange}
            aria-busy={branch.pending || undefined}
            className={branch.pending ? "opacity-60" : undefined}
          />
        ) : null}
        {text ? <ChatMessageCopyAction value={text} /> : null}
        {onRegenerate && isLast ? (
          <ChatMessageAction
            aria-label="Regenerate"
            disabled={busy}
            onClick={onRegenerate}
          >
            <RefreshCwIcon />
          </ChatMessageAction>
        ) : null}
        {loadTrace && message.metadata?.runId ? (
          <RunDetails loadTrace={loadTrace} />
        ) : null}
        <FooterUsage usage={message.metadata?.usage} />
      </ChatMessageActions>
    </MessageFooter>
  );
}

export function AssistantMessage(props: AssistantMessageProps) {
  const { message, streaming, isLast, onRegenerate, busy } = props;
  const status = message.metadata?.status;
  const error = message.metadata?.error;
  const failed = (status === "failed" || status === "refused") && error;
  return (
    <Message data-role="assistant" data-status={status ?? "streaming"}>
      <MessageAvatar className="max-sm:hidden" aria-hidden="true">
        <SparklesIcon className="size-4" />
      </MessageAvatar>
      <MessageContent>
        <AssistantParts
          message={message}
          streaming={streaming}
          isLast={isLast}
          onApproval={props.onApproval}
          onAnswer={props.onAnswer}
          busy={busy}
        />
        {streaming && !hasVisibleContent(message) ? (
          <ThinkingIndicator />
        ) : null}
        <StatusNotices message={message} />
        {failed ? (
          <TurnError
            error={error}
            onRetry={onRegenerate}
            retryable={isLast}
            busy={busy}
          />
        ) : null}
        <AssistantFooter {...props} />
      </MessageContent>
    </Message>
  );
}

export function UserMessage({ message }: { message: ChatUIMessage }) {
  const text = textOf(message);
  const files = message.parts.filter(
    (part): part is Part & FilePartData => part.type === "file",
  );
  return (
    <Message align="end" data-role="user">
      <MessageContent className="items-end">
        {files.length > 0 ? <FileParts files={files} /> : null}
        {text ? (
          <Bubble align="end" className="max-w-[min(85%,36rem)]">
            <BubbleContent className="whitespace-pre-wrap">
              {text}
            </BubbleContent>
          </Bubble>
        ) : null}
      </MessageContent>
    </Message>
  );
}

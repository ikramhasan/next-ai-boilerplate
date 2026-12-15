"use client";

import { ArrowRightLeftIcon, RefreshCwIcon, SquareIcon } from "lucide-react";
import { useTranslations } from "next-intl";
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
import { Link } from "@/i18n/navigation";
import {
  type ChatErrorKind,
  type ChatUIMessage,
  isFullUsage,
} from "@/lib/ai/chat/types";
import { isModelId, MODELS } from "@/lib/ai/models";
import { ASK_USER_TOOL, type AskUserOutput } from "@/lib/ai/tools/schemas";
import { chatErrorText } from "@/lib/chat-ui/errors";
import { isRatableStatus } from "@/lib/feedback/types";
import { ActivityBlock, type ActivityItem } from "./activity-block";
import { ApprovalPart } from "./approval-part";
import {
  ConnectCard,
  ConnectContinue,
  type MessageConnections,
  useMessageConnections,
} from "./connect-card";
import { MANAGE_CONNECTIONS_TOOL } from "./connect-card-state";
import { MessageFeedback, type MessageFeedbackProps } from "./message-feedback";
import { type FilePartData, FileParts } from "./message-parts";
import { MessageSourcesAction } from "./message-sources";
import { QuestionPart } from "./question-part";
import { sourcesOf } from "./sources";
import { ToolPart, type ToolPartData } from "./tool-part";
import {
  isBackgroundTool,
  presentationOf,
  toolNameOf,
  wentThroughApproval,
} from "./tool-presentation";

/*
 * One message of the conversation, from a `ChatUIMessage`: every part in
 * order through the design system, plus what the message's status adds
 * (an error with a retry, a "stopped" notice, a fallback notice) and the
 * footer (copy, rating, regenerate, versions, run details, usage). Parts it does
 * not know render nothing.
 *
 * Presentational: everything it does goes through the callbacks, so the
 * storyboard can show any state from fixtures.
 */

/** A model's display name; an id the app no longer offers as is. */
function modelName(id: string | undefined, unknown: string): string {
  if (!id) {
    return unknown;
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
  /**
   * Thumbs up and down on an answer that finished with content. Absent:
   * nothing renders; without `onRate`: the rating as a read-only mark.
   */
  feedback?: MessageFeedbackProps;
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
  readOnly,
  live,
  streaming,
}: {
  part: Part;
  /** The message is being written. */
  streaming: boolean;
  /** The text part the caret follows. */
  animating: boolean;
  onApproval?: AssistantMessageProps["onApproval"];
  onAnswer?: AssistantMessageProps["onAnswer"];
  /** The message waits for the user's answers or approval. */
  waiting: boolean;
  busy?: boolean;
  readOnly?: boolean;
  /** Today's status of the message's apps (see `ConnectCard`). */
  live: MessageConnections["live"];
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
    presentationOf(toolNameOf(part)).approval &&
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
  readOnly,
  onSend,
}: Pick<
  AssistantMessageProps,
  | "message"
  | "streaming"
  | "isLast"
  | "onApproval"
  | "onAnswer"
  | "busy"
  | "readOnly"
  | "onSend"
>) {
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

const ERROR_LINK = buttonVariants({
  variant: "ghost",
  size: "xs",
  className: "text-muted-foreground hover:text-foreground",
});

function errorAction(kind: ChatErrorKind, label: string): ReactNode {
  if (kind === "context-length") {
    return (
      <Link href="/" className={ERROR_LINK}>
        {label}
      </Link>
    );
  }
  return null;
}

/**
 * What failed, as the block shows it: a turn's error from the message's
 * metadata (`kind`), or a refused request (`kind` and its `reason`). The
 * text is always the viewer's language, never the server's `message`.
 */
interface TurnErrorInfo {
  kind: ChatErrorKind;
  reason?: string;
  retryAfter?: number;
}

export function TurnError({
  error,
  onRetry,
  retryable = true,
  busy = false,
}: {
  error: TurnErrorInfo;
  onRetry?: () => void;
  retryable?: boolean;
  busy?: boolean;
}) {
  const t = useTranslations("chat");
  const action = errorAction(error.kind, t("message.startNewChat"));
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
        <ChatErrorDescription>{chatErrorText(t, error)}</ChatErrorDescription>
      </ChatErrorHeader>
      {canRetry || action ? (
        <ChatErrorActions>
          {canRetry ? (
            <ChatErrorRetry
              retryAfter={error.retryAfter}
              pending={busy}
              onClick={onRetry}
            />
          ) : null}
          {action}
        </ChatErrorActions>
      ) : null}
    </ChatError>
  );
}

function StatusNotices({
  message,
  readOnly = false,
}: {
  message: ChatUIMessage;
  readOnly?: boolean;
}) {
  const t = useTranslations("chat.message");
  const tReadOnly = useTranslations("chat.readOnly");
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
            {t("fallback", {
              model: modelName(usage.model, t("theModel")),
              requested: modelName(usage.requestedModel, t("theModel")),
            })}
          </ChatNoticeText>
        </ChatNotice>
      ) : null}
      {metadata?.status === "stopped" ? (
        <ChatNotice data-notice="stopped">
          <ChatNoticeIcon>
            <SquareIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>
            {readOnly ? tReadOnly("stopped") : t("stopped")}
          </ChatNoticeText>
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
  const t = useTranslations("chat.message");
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
          <RunInspectorError>{t("traceFailed")}</RunInspectorError>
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
          model: usage.model ? modelName(usage.model, usage.model) : undefined,
          requestedModel: usage.requestedModel
            ? modelName(usage.requestedModel, usage.requestedModel)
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
  feedback,
}: Omit<
  AssistantMessageProps,
  "onApproval" | "onAnswer" | "readOnly" | "onSend"
>) {
  const t = useTranslations("chat.message");
  const text = textOf(message);
  return (
    <MessageFooter
      // Reserved while streaming so nothing moves when the actions appear.
      data-pending={streaming || undefined}
      inert={streaming}
      className="min-h-8 data-pending:invisible"
    >
      {/* Wraps on a phone: versions, five actions and the credits do not fit. */}
      <ChatMessageActions className="flex-wrap">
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
        {feedback && !streaming && isRatableStatus(message.metadata?.status) ? (
          <MessageFeedback value={feedback.value} onRate={feedback.onRate} />
        ) : null}
        {onRegenerate && isLast ? (
          <ChatMessageAction
            aria-label={t("regenerate")}
            disabled={busy}
            onClick={onRegenerate}
          >
            <RefreshCwIcon />
          </ChatMessageAction>
        ) : null}
        {loadTrace && message.metadata?.runId ? (
          <RunDetails loadTrace={loadTrace} />
        ) : null}
        <MessageSourcesAction sources={sourcesOf(message.parts)} />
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
      <MessageContent>
        <AssistantParts
          message={message}
          streaming={streaming}
          isLast={isLast}
          onApproval={props.onApproval}
          onAnswer={props.onAnswer}
          busy={busy}
          readOnly={props.readOnly}
          onSend={props.onSend}
        />
        {streaming && !hasVisibleContent(message) ? (
          <ThinkingIndicator />
        ) : null}
        <StatusNotices message={message} readOnly={props.readOnly} />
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

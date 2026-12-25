"use client";

import {
  ArrowRightLeftIcon,
  GitBranchIcon,
  PauseIcon,
  RefreshCwIcon,
  SquareIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { BranchNavigator } from "@/components/ui/branch-navigator";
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
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import { MessageCredits } from "@/components/ui/message-credits";
import { MessageTime } from "@/components/ui/message-time";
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
import { Link } from "@/i18n/navigation";
import {
  type ChatErrorKind,
  type ChatUIMessage,
  cutShortOf,
  isFullUsage,
} from "@/lib/ai/chat/types";
import { modelDisplayName } from "@/lib/ai/models";
import { trackInBrowser } from "@/lib/analytics/browser";
import { chatErrorText } from "@/lib/chat-ui/errors";
import type { CreditOffer } from "@/lib/credits/plan";
import { isRatableStatus } from "@/lib/feedback/types";
import { useChatTray } from "./chat-tray";
import { useCreditOffer } from "./credit-offer";
import {
  AssistantParts,
  hasVisibleContent,
  ThinkingIndicator,
  textOf,
} from "./message-body";
import { MessageFeedback, type MessageFeedbackProps } from "./message-feedback";
import { MessageSourcesAction } from "./message-sources";
import { sourcesOf } from "./sources";

/*
 * One assistant message of the conversation, from a `ChatUIMessage`: every
 * part in order (`message-body.tsx`, shared with a shared chat's page and
 * with user messages), plus what the message's status adds
 * (an error with a retry, a "stopped" notice, a fallback notice) and the
 * footer (copy, rating, regenerate, branch off, versions, run details, usage). Parts it does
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
  return modelDisplayName(id) ?? id;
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
  /** Continue from this answer in a new chat; settles once it is open. */
  onBranchOff?: (messageId: string) => Promise<void>;
  /** Loads the run inspector's data when it opens. */
  loadTrace?: () => Promise<RunData | null>;
  /** Retries wait while another request runs. */
  busy?: boolean;
  /**
   * Thumbs up and down on an answer that finished with content. Absent:
   * nothing renders; without `onRate`: the rating as a read-only mark.
   */
  feedback?: MessageFeedbackProps;
  /**
   * Someone else reads this chat (no handlers): the wording speaks of "the
   * user", and a question or approval still waiting on the latest turn
   * says so.
   */
  readOnly?: boolean;
}

const ERROR_LINK = buttonVariants({
  variant: "ghost",
  size: "xs",
  className: "text-muted-foreground hover:text-foreground",
});

function errorAction(
  kind: ChatErrorKind,
  labels: { newChat: string; upgrade: string; buyCredits: string },
  offer: CreditOffer,
): ReactNode {
  if (kind === "context-length") {
    return (
      <Link href="/" className={ERROR_LINK}>
        {labels.newChat}
      </Link>
    );
  }
  // Only where something is sold, and never in someone else's view of a
  // chat: the plans on the Free plan, a credit pack on a paid one.
  if (kind === "out-of-credits" && offer === "upgrade") {
    return (
      <Link
        href="/settings/billing"
        className={ERROR_LINK}
        onClick={() => trackInBrowser("upgrade_clicked", { from: "chat" })}
      >
        {labels.upgrade}
      </Link>
    );
  }
  if (kind === "out-of-credits" && offer === "buy-credits") {
    return (
      <Link
        href="/settings/billing#credits"
        className={ERROR_LINK}
        onClick={() => trackInBrowser("buy_credits_clicked", { from: "chat" })}
      >
        {labels.buyCredits}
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
  const offer = useCreditOffer();
  const action = errorAction(
    error.kind,
    {
      newChat: t("message.startNewChat"),
      upgrade: t("message.upgrade"),
      buyCredits: t("message.buyCredits"),
    },
    offer,
  );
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
  // On the latest answer the composer's tray says it, with "Continue".
  const tray = useChatTray();
  const trayed = tray?.messageId === message.id && tray.cutShort;
  const cutShort = trayed ? null : cutShortOf(metadata);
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
      {cutShort ? (
        <ChatNotice data-notice={cutShort}>
          <ChatNoticeIcon>
            <PauseIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>{t(`cutShort.${cutShort}`)}</ChatNoticeText>
        </ChatNotice>
      ) : null}
    </>
  );
}

/**
 * The line above an answer that started from a summary of the messages
 * before it (`src/lib/ai/chat/compaction.ts`), or under the answer the user
 * had it made at. The messages stay on screen;
 * only the model reads the summary in their place.
 */
function CompactedNotice() {
  const t = useTranslations("chat.message");
  return (
    <ChatNotice align="center" data-notice="compacted">
      <ChatNoticeText>{t("compacted")}</ChatNoticeText>
    </ChatNotice>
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
 * the answer's credits alone (the server sent nothing more). Nothing for a
 * branch's copy of an answer: it cost nothing, the original did.
 */
function FooterUsage({ metadata }: { metadata: ChatUIMessage["metadata"] }) {
  const usage = metadata?.usage;
  if (metadata?.branched) {
    return null;
  }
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

function FooterTime({ metadata }: { metadata: ChatUIMessage["metadata"] }) {
  return metadata?.sentAt === undefined ? null : (
    <MessageTime sentAt={metadata.sentAt} />
  );
}

function BranchOffAction({
  messageId,
  onBranchOff,
}: {
  messageId: string;
  onBranchOff: (messageId: string) => Promise<void>;
}) {
  const t = useTranslations("chat.message");
  const [pending, setPending] = useState(false);
  return (
    <ChatMessageAction
      aria-label={t("branch")}
      aria-busy={pending || undefined}
      disabled={pending}
      // Keyboard focus stays when the request fails.
      focusableWhenDisabled
      onClick={() => {
        setPending(true);
        onBranchOff(messageId).finally(() => setPending(false));
      }}
    >
      <GitBranchIcon />
    </ChatMessageAction>
  );
}

function AssistantFooter({
  message,
  streaming,
  isLast,
  branch,
  onRegenerate,
  onBranchOff,
  loadTrace,
  busy,
  feedback,
}: Omit<AssistantMessageProps, "readOnly">) {
  const t = useTranslations("chat.message");
  const text = textOf(message);
  const finished = !streaming && isRatableStatus(message.metadata?.status);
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
        {feedback && finished ? (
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
        {onBranchOff && finished ? (
          <BranchOffAction messageId={message.id} onBranchOff={onBranchOff} />
        ) : null}
        {loadTrace && message.metadata?.runId ? (
          <RunDetails loadTrace={loadTrace} />
        ) : null}
        <MessageSourcesAction sources={sourcesOf(message.parts)} />
        <FooterUsage metadata={message.metadata} />
        <FooterTime metadata={message.metadata} />
      </ChatMessageActions>
    </MessageFooter>
  );
}

export function AssistantMessage(props: AssistantMessageProps) {
  const { message, streaming, isLast, onRegenerate, busy } = props;
  const status = message.metadata?.status;
  const error = message.metadata?.error;
  const failed = (status === "failed" || status === "refused") && error;
  const compaction = message.metadata?.compaction;
  return (
    <Message data-role="assistant" data-status={status ?? "streaming"}>
      <MessageContent>
        {/* Only over an answer that started: a stop during the summary
            leaves none, even if the summary then finished. */}
        {compaction === "done" && hasVisibleContent(message) ? (
          <CompactedNotice />
        ) : null}
        <AssistantParts
          message={message}
          streaming={streaming}
          isLast={isLast}
          readOnly={props.readOnly}
        />
        {streaming && !hasVisibleContent(message) ? (
          <ThinkingIndicator compacting={compaction === "running"} />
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
        {/* Summarized through this answer ("Compact now"). */}
        {message.metadata?.compactedAfter ? <CompactedNotice /> : null}
      </MessageContent>
    </Message>
  );
}

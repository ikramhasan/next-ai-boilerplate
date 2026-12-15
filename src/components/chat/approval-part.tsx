"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  ChatTool,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { AnswerCard } from "./answer-card";
import type { ToolPartData } from "./tool-part";
import {
  presentationOf,
  stepStateOf,
  type ToolStep,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";

/*
 * A tool that needs the user's approval (`needsApproval`, with an
 * `approval` presentation: `sendNoteToSelf`, `requestApproval`). It looks
 * like a question, because it is one: while the message waits, the request
 * on the questionnaire's surface card (title, what it changes, Decline and
 * Approve); once answered, or once the chat moved on, the answer card with
 * the request and its outcome. The wording comes from the presentation; the
 * model's text is only ever rendered as text. Read by someone else
 * (`readOnly`), a request still waiting says it waits for the user, with no
 * buttons.
 */

function stepOf(part: ToolPartData): ToolStep<unknown, unknown> {
  return {
    state: stepStateOf(part),
    input:
      typeof part.input === "object" && part.input !== null
        ? part.input
        : undefined,
    output: part.output,
  };
}

function RequestCard({
  part,
  approvalId,
  disabled,
  onApproval,
}: {
  part: ToolPartData;
  approvalId: string;
  disabled: boolean;
  onApproval?: (approvalId: string, approved: boolean) => void;
}) {
  const words = useToolWords();
  const { t } = words;
  const name = toolNameOf(part);
  const presentation = presentationOf(name);
  const step = stepOf(part);
  const title = presentation.approval?.title(step, words) ?? t("approveThis");
  const description = presentation.approval?.description?.(step);
  const preview = presentation.preview?.(step, words);
  return (
    <section
      data-tool={name}
      data-slot="approval-request"
      aria-label={title}
      className="flex w-full max-w-xl min-w-0 flex-col gap-1 rounded-3xl bg-surface p-2 text-surface-foreground shadow-surface"
    >
      <h3 className="px-2 pt-2 pb-1 font-heading text-base font-semibold text-pretty wrap-break-word text-foreground">
        {title}
      </h3>
      {description ? (
        <p className="px-2 pb-1 text-sm whitespace-pre-wrap text-pretty wrap-break-word text-muted-foreground">
          {description}
        </p>
      ) : null}
      {preview ? (
        <div className="mx-2 mt-1 flex flex-col gap-1 rounded-2xl bg-surface-secondary px-3 py-2.5 text-sm">
          <span className="font-medium text-pretty wrap-break-word">
            {preview.title}
          </span>
          {preview.body ? (
            <span className="whitespace-pre-wrap text-pretty wrap-break-word text-muted-foreground">
              {preview.body}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="flex min-h-12 items-center justify-end gap-2 p-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() => onApproval?.(approvalId, false)}
        >
          {t("decline")}
        </Button>
        <Button
          size="sm"
          disabled={disabled}
          onClick={() => onApproval?.(approvalId, true)}
        >
          {presentation.approval?.approve(words) ?? t("approve")}
        </Button>
      </div>
    </section>
  );
}

export function ApprovalPart({
  part,
  waiting,
  disabled = false,
  onApproval,
  readOnly = false,
}: {
  part: ToolPartData;
  /** The message waits for the user (the chat's latest turn). */
  waiting: boolean;
  /** No answers while another request is in flight. */
  disabled?: boolean;
  onApproval?: (approvalId: string, approved: boolean) => void;
  /** Someone else's chat: a waiting request is shown, never answerable. */
  readOnly?: boolean;
}) {
  const words = useToolWords();
  const { t } = words;
  const tReadOnly = useTranslations("chat.readOnly");
  const name = toolNameOf(part);
  const presentation = presentationOf(name);
  const Icon = presentation.icon;
  const approvalId = part.approval?.id;

  if (part.state === "input-streaming") {
    return (
      <ChatTool state="input-streaming" data-tool={name} className="max-w-xl">
        <ChatToolTrigger>
          <ChatToolStatusIcon>
            <Icon />
          </ChatToolStatusIcon>
          <span className="min-w-0 truncate">{t("preparingRequest")}</span>
        </ChatToolTrigger>
      </ChatTool>
    );
  }

  const pending = part.state === "approval-requested" && waiting;
  if (pending && readOnly) {
    const step = stepOf(part);
    const title =
      presentation.approval?.title(step, words) ??
      presentation.label(step, words);
    return (
      <AnswerCard
        tool={name}
        label={title}
        items={[
          {
            key: part.toolCallId,
            question: title,
            answer: tReadOnly("awaitingApproval"),
            muted: true,
          },
        ]}
      />
    );
  }

  if (pending && approvalId) {
    return (
      <RequestCard
        part={part}
        approvalId={approvalId}
        disabled={disabled}
        onApproval={onApproval}
      />
    );
  }

  const step = stepOf(part);
  // A request the user never answered (they wrote a new message) was
  // declined: that is what the model was told.
  const declined =
    part.state === "output-denied" ||
    part.state === "approval-requested" ||
    part.approval?.approved === false;
  const title =
    presentation.approval?.title(step, words) ??
    presentation.label(step, words);
  return (
    <AnswerCard
      tool={name}
      label={title}
      items={[
        {
          key: part.toolCallId,
          question: title,
          answer:
            presentation.approval?.outcome({ ...step, declined }, words) ??
            (declined ? t("declined") : t("approved")),
          muted: declined,
        },
      ]}
    />
  );
}

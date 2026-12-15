"use client";

import { LockIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ChatTool,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { AnswerCard } from "./answer-card";
import { useChatAudience } from "./chat-audience";
import { MemoryEntryPreview } from "./memory-entry-preview";
import { ToolLinkRow } from "./tool-link";
import type { ToolPartData } from "./tool-part";
import {
  type ApprovalDetail,
  presentationOf,
  stepStateOf,
  type ToolPresentation,
  type ToolStep,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";

/** Actions shown before "Show all" (a batch may hold up to 50). */
const VISIBLE_ACTIONS = 4;

/*
 * A tool that needs the user's approval (`needsApproval`, with an
 * `approval` presentation: `sendNoteToSelf`, `requestApproval`). It looks
 * like a question, because it is one: while the message waits, the request
 * on the questionnaire's surface card (title, what it changes, Decline and
 * Approve); once answered, or once the chat moved on, the answer card with
 * the request and its outcome. The wording comes from the presentation; the
 * model's text is only ever rendered as text. Read by someone else
 * (`readOnly`: an admin, or a viewer of a shared chat), a request still
 * waiting says it waits for the user, with no buttons.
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

/** One action the approval would run: its name, app and main arguments. */
function DetailBlock({
  detail,
  titled,
}: {
  detail: ApprovalDetail;
  /** Off for a lone action: the card's title already names it. */
  titled: boolean;
}) {
  const { t } = useToolWords();
  if (!titled && detail.fields.length === 0) {
    return null;
  }
  return (
    <div
      data-slot="approval-detail"
      className="flex min-w-0 flex-col gap-2 rounded-2xl bg-surface-secondary px-3 py-2.5 text-sm"
    >
      <div
        className={
          titled ? "flex min-w-0 flex-wrap items-baseline gap-x-2" : "sr-only"
        }
      >
        <span className="font-medium text-pretty wrap-break-word text-foreground">
          {detail.title}
        </span>
        {detail.subtitle ? (
          <span className="text-xs text-muted-foreground">
            {detail.subtitle}
          </span>
        ) : null}
      </div>
      {detail.fields.length > 0 ? (
        <dl className="grid min-w-0 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
          {detail.fields.map((field) => (
            <div key={field.key} className="contents">
              <dt className="max-w-36 truncate text-muted-foreground">
                {field.label}
              </dt>
              <dd
                className="line-clamp-3 min-w-0 text-pretty [overflow-wrap:anywhere] text-foreground"
                title={field.masked ? undefined : field.value}
              >
                {field.masked ? (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <LockIcon aria-hidden className="size-3" />
                    <span aria-hidden>{field.value}</span>
                    <span className="sr-only">{t("hidden")}</span>
                  </span>
                ) : (
                  field.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {detail.more > 0 ? (
        <span className="text-xs text-muted-foreground">
          {t("moreDetails", { count: detail.more })}
        </span>
      ) : null}
    </div>
  );
}

function Details({ details }: { details: readonly ApprovalDetail[] }) {
  const { t } = useToolWords();
  const [all, setAll] = useState(false);
  const shown = all ? details : details.slice(0, VISIBLE_ACTIONS);
  const hidden = details.length - shown.length;
  return (
    <div className="mx-2 mt-1 flex flex-col gap-1.5">
      {shown.map((detail) => (
        <DetailBlock
          key={detail.key}
          detail={detail}
          titled={details.length > 1}
        />
      ))}
      {hidden > 0 ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {t("moreActions", { count: hidden })}
        </Button>
      ) : null}
    </div>
  );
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
  // Only the owner gets the request card.
  const presentation = presentationOf(name);
  const step = stepOf(part);
  const title = presentation.approval?.title(step, words) ?? t("approveThis");
  const description = presentation.approval?.description?.(step, words);
  const preview = presentation.preview?.(step, words);
  const details = presentation.approval?.details?.(step, words) ?? [];
  // A memory to forget is shown in its own words, looked up on the server
  // for the viewer's own id (never the model's words for it).
  const forgets =
    name === "deleteMemory" &&
    typeof (step.input as { id?: unknown } | undefined)?.id === "string"
      ? (step.input as { id: string }).id
      : null;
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
      {forgets ? <MemoryEntryPreview entryRef={forgets} /> : null}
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
      {details.length > 0 ? <Details details={details} /> : null}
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

/** While the request's input streams, before it is known whether it asks. */
function PreparingRequest({
  name,
  icon: Icon,
  still,
}: {
  name: string;
  icon: ToolPresentation["icon"];
  /** A snapshot: a request it caught being written does not shimmer. */
  still: boolean;
}) {
  const { t } = useToolWords();
  return (
    <ChatTool
      state="input-streaming"
      active={still ? false : undefined}
      data-tool={name}
      className="max-w-xl"
    >
      <ChatToolTrigger>
        <ChatToolStatusIcon>
          <Icon />
        </ChatToolStatusIcon>
        <span className="min-w-0 truncate">{t("preparingRequest")}</span>
      </ChatToolTrigger>
    </ChatTool>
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
  const audience = useChatAudience();
  const presentation = presentationOf(name, audience);
  const approvalId = part.approval?.id;
  const step = stepOf(part);

  if (part.state === "input-streaming") {
    return (
      <PreparingRequest
        name={name}
        icon={presentation.icon}
        still={audience === "shared"}
      />
    );
  }

  const pending = part.state === "approval-requested" && waiting;
  if (pending && readOnly) {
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

  // A request the user never answered (they wrote a new message) was
  // declined: that is what the model was told.
  const declined =
    part.state === "output-denied" ||
    part.state === "approval-requested" ||
    part.approval?.approved === false;
  const title =
    presentation.approval?.title(step, words) ??
    presentation.label(step, words);
  const link =
    readOnly || declined ? undefined : presentation.link?.(step, words);
  return (
    <AnswerCard
      tool={name}
      label={title}
      items={[
        {
          key: part.toolCallId,
          question: presentation.approval?.question?.(step, words) ?? title,
          answer:
            presentation.approval?.outcome({ ...step, declined }, words) ??
            (declined ? t("declined") : t("approved")),
          muted: declined,
          ...(link ? { extra: <ToolLinkRow link={link} /> } : {}),
        },
      ]}
    />
  );
}

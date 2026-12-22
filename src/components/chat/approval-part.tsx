"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useChatAudience } from "./chat-audience";
import { MemoryEntryPreview } from "./memory-entry-preview";
import {
  ApprovalDetails,
  PreviewText,
  rowBody,
  stepOfPart,
  ToolCodeBlock,
  type ToolPartData,
} from "./tool-part";
import {
  presentationOf,
  type ToolPresentation,
  type ToolStep,
  type ToolWords,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";
import { ToolRow, WaitingLine } from "./tool-row";
import { TrayHeader, TrayMark } from "./tray-parts";

/** Actions shown before "Show all" (a batch may hold up to 50). */
const VISIBLE_ACTIONS = 4;

/*
 * A tool call that asked for the user's approval (`approval.ts`), with an
 * `approval` presentation.
 *
 * - In the message: while it waits, one waiting line; the request itself
 *   is in the composer's tray (`ApprovalRequest`, `chat-tray.tsx`). Once
 *   answered, or once the chat moved on, one row like every other step:
 *   what happened ("Sent a note to your email", "Declined: …"), opening
 *   onto what was asked.
 * - Read by someone else (`readOnly`: an admin, a viewer of a share), a
 *   request still waiting says it waits for the user.
 *
 * The wording comes from the presentation; the model's text is only ever
 * rendered as text.
 */

/** An answered request's row: what it did, or that it was declined. */
function settledLabel(
  presentation: ToolPresentation,
  step: ToolStep<unknown, unknown>,
  words: ToolWords,
  declined: boolean,
): string {
  const approval = presentation.approval;
  if (declined) {
    return approval?.declined(step, words) ?? words.t("declined");
  }
  return approval?.approved?.(step, words) ?? presentation.label(step, words);
}

/** The memory entry a forget request names (shown from the server). */
function forgottenRef(
  name: string,
  step: ToolStep<unknown, unknown>,
): string | null {
  const id = (step.input as { id?: unknown } | undefined)?.id;
  return name === "deleteMemory" && typeof id === "string" ? id : null;
}

export function ApprovalPart({
  part,
  waiting,
  streaming = false,
  readOnly = false,
}: {
  part: ToolPartData;
  /** The message waits for the user (the chat's latest turn). */
  waiting: boolean;
  /** The message is being written: a request is about to wait. */
  streaming?: boolean;
  /** Someone else's chat: a waiting request is shown, never answerable. */
  readOnly?: boolean;
}) {
  const words = useToolWords();
  const { t } = words;
  const tApprovals = useTranslations("chat.approvals");
  const tReadOnly = useTranslations("chat.readOnly");
  const name = toolNameOf(part);
  const audience = useChatAudience();
  const presentation = presentationOf(name, audience);
  const step = stepOfPart(part);

  if (part.state === "input-streaming") {
    return (
      <ToolRow
        tool={name}
        state="running"
        label={t("preparingRequest")}
        live={audience === "owner"}
      />
    );
  }

  if (part.state === "approval-requested" && (waiting || streaming)) {
    return (
      <WaitingLine
        tool={name}
        label={readOnly ? tReadOnly("awaitingApproval") : tApprovals("waiting")}
      />
    );
  }

  // A request the user never answered (they wrote a new message) was
  // declined: that is what the model was told.
  const declined =
    part.state === "output-denied" ||
    part.state === "approval-requested" ||
    part.approval?.approved === false;
  const approval = presentation.approval;
  const label = settledLabel(presentation, step, words, declined);
  const running = !declined && step.state === "running";
  return (
    <ToolRow
      tool={name}
      state={declined ? "declined" : step.state}
      label={label}
      failed={!declined && step.state === "error"}
      live={running && audience === "owner"}
    >
      {rowBody({
        code: presentation.code?.(step),
        description: approval?.description?.(step, words),
        preview: presentation.preview?.(step, words),
        details: approval?.details?.(step, words),
        link:
          readOnly || declined ? undefined : presentation.link?.(step, words),
      })}
    </ToolRow>
  );
}

/** What exactly the request would run, in words, under its header. */
function RequestBody({ part, name }: { part: ToolPartData; name: string }) {
  const words = useToolWords();
  const [all, setAll] = useState(false);
  const presentation = presentationOf(name);
  const step = stepOfPart(part);
  const description = presentation.approval?.description?.(step, words);
  const code = presentation.code?.(step);
  const preview = presentation.preview?.(step, words);
  const details = (presentation.approval?.details?.(step, words) ?? []).filter(
    (detail, _index, every) => detail.fields.length > 0 || every.length > 1,
  );
  const shownDetails = all ? details : details.slice(0, VISIBLE_ACTIONS);
  const hidden = details.length - shownDetails.length;
  // A memory to forget is shown in its own words, looked up on the server
  // for the viewer's own id (never the model's words for it).
  const forgets = forgottenRef(name, step);
  if (!(description || code || forgets || preview || details.length > 0)) {
    return null;
  }
  return (
    <div className="flex max-h-[40dvh] min-w-0 flex-col gap-2 overflow-y-auto px-3 pb-3 text-sm text-muted-foreground sm:ps-11">
      {description ? (
        <p className="whitespace-pre-wrap text-pretty wrap-break-word">
          {description}
        </p>
      ) : null}
      {code ? <ToolCodeBlock code={code} /> : null}
      {forgets ? <MemoryEntryPreview entryRef={forgets} /> : null}
      {preview ? <PreviewText preview={preview} /> : null}
      {shownDetails.length > 0 ? (
        <ApprovalDetails details={shownDetails} />
      ) : null}
      {hidden > 0 ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ms-3 self-start text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {words.t("moreActions", { count: hidden })}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The request in the composer's tray: its icon, the question ("Send email
 * with Gmail?"), Decline and Approve; under them what exactly would run,
 * in words. Only the owner ever gets it.
 */
export function ApprovalRequest({
  part,
  disabled,
  onApproval,
}: {
  part: ToolPartData;
  disabled: boolean;
  onApproval: (approvalId: string, approved: boolean) => void;
}) {
  const words = useToolWords();
  const { t } = words;
  const name = toolNameOf(part);
  const presentation = presentationOf(name);
  const step = stepOfPart(part);
  const approvalId = part.approval?.id;
  const title = presentation.approval?.title(step, words) ?? t("approveThis");
  const Icon = presentation.icon;
  return (
    <section
      data-slot="approval-request"
      data-tool={name}
      aria-label={title}
      className="flex min-w-0 flex-col"
    >
      <TrayHeader
        mark={
          <TrayMark>
            <Icon />
          </TrayMark>
        }
        title={title}
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || !approvalId}
              onClick={() => approvalId && onApproval(approvalId, false)}
            >
              {t("decline")}
            </Button>
            <Button
              size="sm"
              disabled={disabled || !approvalId}
              onClick={() => approvalId && onApproval(approvalId, true)}
            >
              {presentation.approval?.approve(words) ?? t("approve")}
            </Button>
          </>
        }
      />
      <RequestBody part={part} name={name} />
    </section>
  );
}

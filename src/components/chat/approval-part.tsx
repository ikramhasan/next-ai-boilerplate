"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { VerticalScroll } from "@/components/ui/vertical-scroll";
import { allowNamedToolAction } from "@/lib/mcp/actions";
import { useChatAudience } from "./chat-audience";
import { MemoryEntryPreview } from "./memory-entry-preview";
import { ServerArguments } from "./server-arguments";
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
import { useNamedServers } from "./use-named-servers";
import { visibleCode } from "./visible-code";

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

/**
 * What exactly the request would run, in words, under its header. All of it:
 * the text and arguments are the model's, which may be following a page or a
 * file it read, and the user can only refuse what they are shown.
 */
function RequestBody({ part, name }: { part: ToolPartData; name: string }) {
  const words = useToolWords();
  const [all, setAll] = useState(false);
  const presentation = presentationOf(name);
  const step = stepOfPart(part);
  const description = presentation.approval?.description?.(step, words);
  const code = presentation.code?.(step);
  const preview = presentation.preview?.(step, words);
  const calls = name === "callServerTool";
  const details = (
    (calls ? null : presentation.approval?.details?.(step, words, true)) ?? []
  ).filter(
    (detail, _index, every) => detail.fields.length > 0 || every.length > 1,
  );
  const shownDetails = all ? details : details.slice(0, VISIBLE_ACTIONS);
  const hidden = details.length - shownDetails.length;
  // A memory to forget is shown in its own words, looked up on the server
  // for the viewer's own id (never the model's words for it).
  const forgets = forgottenRef(name, step);
  const sent = calls
    ? (step.input as { arguments?: object } | undefined)?.arguments
    : undefined;
  const sends = sent !== undefined && Object.keys(sent).length > 0;
  if (
    !(sends || description || code || forgets || preview || details.length > 0)
  ) {
    return null;
  }
  return (
    <VerticalScroll className="flex max-h-[40dvh] min-w-0 flex-col gap-2 px-3 pb-3 text-sm text-muted-foreground sm:ps-11">
      {description ? (
        <p className="whitespace-pre-wrap text-pretty wrap-break-word">
          {visibleCode(description)}
        </p>
      ) : null}
      {code ? <ToolCodeBlock code={code} /> : null}
      {forgets ? <MemoryEntryPreview entryRef={forgets} /> : null}
      {preview ? <PreviewText preview={preview} full /> : null}
      {sends ? <ServerArguments value={sent} /> : null}
      {shownDetails.length > 0 ? (
        <ApprovalDetails details={shownDetails} full />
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
    </VerticalScroll>
  );
}

/**
 * The request in the composer's tray: its icon, the question ("Send email
 * with Gmail?"), Decline and Approve; under them what exactly would run,
 * in words. Only the owner ever gets it.
 */
/** The call a request would make to one of the user's own servers. */
function serverCallOf(
  name: string,
  step: ToolStep<unknown, unknown>,
): { server: string; tool: string | null } | null {
  const { server, tool } = (step.input ?? {}) as {
    server?: unknown;
    tool?: unknown;
  };
  return (name === "callServerTool" || name === "readServerResource") &&
    typeof server === "string"
    ? { server, tool: typeof tool === "string" ? tool : null }
    : null;
}

/** Where the call goes, and whether the next one like it should ask. */
function ServerCallNote({
  call,
  always,
  onAlways,
}: {
  call: { server: string; tool: string | null };
  always: string | null;
  /** The version of the tool to allow (its fingerprint), or null. */
  onAlways: (always: string | null) => void;
}) {
  const t = useTranslations("chat.servers");
  const id = useId();
  const [server] = useNamedServers([call.server], call.tool);
  const version = server?.fingerprint;
  return (
    <div className="flex min-w-0 flex-col gap-2 px-3 pb-3 text-sm sm:ps-11">
      {/* Its line is there from the start: nothing moves when it arrives. */}
      <span dir="ltr" className="h-5 truncate text-start text-muted-foreground">
        {server?.host}
      </span>
      {call.tool ? (
        <Field orientation="horizontal" className="w-fit">
          <Checkbox
            id={id}
            checked={always !== null}
            disabled={!version}
            onCheckedChange={(checked) =>
              onAlways((checked === true && version) || null)
            }
          />
          <FieldLabel htmlFor={id} className="font-normal">
            {t("alwaysAllow")}
          </FieldLabel>
        </Field>
      ) : null}
    </div>
  );
}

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
  const serverCall = serverCallOf(name, step);
  const [always, setAlways] = useState<string | null>(null);
  async function approve(id: string) {
    if (always && serverCall?.tool) {
      // Not saved: this call still runs, and the next one asks again.
      await allowNamedToolAction({
        server: serverCall.server,
        tool: serverCall.tool,
        fingerprint: always,
      }).catch(() => undefined);
    }
    onApproval(id, true);
  }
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
              onClick={() => {
                if (approvalId) {
                  approve(approvalId).catch(() => undefined);
                }
              }}
            >
              {presentation.approval?.approve(words) ?? t("approve")}
            </Button>
          </>
        }
      />
      <RequestBody part={part} name={name} />
      {serverCall ? (
        <ServerCallNote
          call={serverCall}
          always={always}
          onAlways={setAlways}
        />
      ) : null}
    </section>
  );
}

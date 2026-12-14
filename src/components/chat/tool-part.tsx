"use client";

import { ClockIcon, MailIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  ChatTool,
  ChatToolApproval,
  ChatToolApprove,
  ChatToolArgs,
  ChatToolCode,
  ChatToolContent,
  ChatToolError,
  ChatToolLabel,
  ChatToolName,
  ChatToolReject,
  ChatToolResult,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { CodeBlockContent } from "@/components/ui/code-block";

/*
 * A tool call in an assistant message. Inputs and outputs are untrusted
 * (they come from the model and the tool), so they are only ever shown as
 * text: JSON in a code block, or plain strings React escapes.
 *
 * `sendNoteToSelf` needs the user's approval: the card opens by itself with
 * the note and Approve / Decline, then follows the call to "Sending…",
 * "Sent" or "Declined".
 */

export interface ToolPartData {
  type: string;
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; reason?: string };
}

type CardState =
  | "input-streaming"
  | "input-available"
  | "output-available"
  | "output-error"
  | "requires-action";

function cardStateOf(part: ToolPartData): CardState {
  switch (part.state) {
    case "input-streaming":
      return "input-streaming";
    case "approval-requested":
      return "requires-action";
    case "approval-responded":
      return part.approval?.approved === false
        ? "output-error"
        : "input-available";
    case "output-available":
      return "output-available";
    case "output-error":
    case "output-denied":
      return "output-error";
    default:
      return "input-available";
  }
}

function json(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return String(value);
  }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toolNameOf(part: ToolPartData): string {
  return part.type.startsWith("tool-") ? part.type.slice(5) : part.type;
}

function timeLabel(part: ToolPartData, state: CardState): ReactNode {
  const zone = text(record(part.input).timeZone);
  if (state === "output-available") {
    return (
      <>
        Checked the time{zone ? " in " : ""}
        {zone ? <ChatToolName>{zone}</ChatToolName> : null}
      </>
    );
  }
  if (state === "output-error") {
    return "Couldn't check the time";
  }
  return "Checking the time";
}

function noteLabel(part: ToolPartData, state: CardState): ReactNode {
  if (part.state === "output-denied" || part.approval?.approved === false) {
    return "You declined to send the note";
  }
  switch (state) {
    case "requires-action":
      return "Send you a note? Waiting for your approval";
    case "output-available":
      return "Sent a note to your email";
    case "output-error":
      return "Couldn't send the note";
    default:
      return "Sending the note";
  }
}

function genericLabel(part: ToolPartData, state: CardState): ReactNode {
  const prefix = state === "output-available" ? "Used" : "Using";
  return (
    <>
      {prefix} <ChatToolName>{toolNameOf(part)}</ChatToolName>
    </>
  );
}

function NotePreview({ input }: { input: unknown }) {
  const subject = text(record(input).subject);
  const body = text(record(input).body);
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-surface-secondary px-3 py-2.5 text-sm">
      <span className="font-medium text-pretty wrap-break-word">
        {subject || "(no subject)"}
      </span>
      <span className="whitespace-pre-wrap text-pretty wrap-break-word text-muted-foreground">
        {body}
      </span>
    </div>
  );
}

function Payload({ label, value }: { label: string; value: unknown }) {
  return (
    <>
      <ChatToolLabel>{label}</ChatToolLabel>
      <ChatToolCode>
        <CodeBlockContent className="max-h-60 overflow-auto">
          {json(value)}
        </CodeBlockContent>
      </ChatToolCode>
    </>
  );
}

function ToolDetails({
  part,
  isNote,
}: {
  part: ToolPartData;
  isNote: boolean;
}) {
  const hasInput = part.input !== undefined && part.state !== "input-streaming";
  return (
    <>
      {hasInput ? (
        <ChatToolArgs>
          {isNote ? (
            <NotePreview input={part.input} />
          ) : (
            <Payload label="Input" value={part.input} />
          )}
        </ChatToolArgs>
      ) : null}
      {part.state === "output-available" ? (
        <ChatToolResult>
          <Payload label="Output" value={part.output} />
        </ChatToolResult>
      ) : null}
      {part.state === "output-error" && part.errorText ? (
        <ChatToolError>{part.errorText}</ChatToolError>
      ) : null}
    </>
  );
}

export function ToolPart({
  part,
  onApproval,
  disabled = false,
}: {
  part: ToolPartData;
  /** Answer an approval request. */
  onApproval?: (approvalId: string, approved: boolean) => void;
  /** No answers while another request is in flight (or in stories). */
  disabled?: boolean;
}) {
  const state = cardStateOf(part);
  const name = toolNameOf(part);
  const isNote = name === "sendNoteToSelf";
  const asking = state === "requires-action";
  let label: ReactNode;
  if (name === "getCurrentTime") {
    label = timeLabel(part, state);
  } else if (isNote) {
    label = noteLabel(part, state);
  } else {
    label = genericLabel(part, state);
  }
  const icon = isNote ? <MailIcon /> : <ClockIcon />;
  const approvalId = part.approval?.id;

  return (
    <ChatTool
      // Opens by itself when it asks for approval.
      key={asking ? "asking" : "settled"}
      state={state}
      defaultOpen={asking}
      data-tool={name}
      className="max-w-xl"
    >
      <ChatToolTrigger>
        <ChatToolStatusIcon>
          {state === "input-available" || state === "input-streaming"
            ? icon
            : undefined}
        </ChatToolStatusIcon>
        <span className="min-w-0 truncate">{label}</span>
      </ChatToolTrigger>
      <ChatToolContent>
        <ToolDetails part={part} isNote={isNote} />
        {approvalId ? (
          <ChatToolApproval>
            <ChatToolReject
              disabled={disabled}
              onClick={() => onApproval?.(approvalId, false)}
            >
              Decline
            </ChatToolReject>
            <ChatToolApprove
              disabled={disabled}
              onClick={() => onApproval?.(approvalId, true)}
            >
              Send note
            </ChatToolApprove>
          </ChatToolApproval>
        ) : null}
      </ChatToolContent>
    </ChatTool>
  );
}

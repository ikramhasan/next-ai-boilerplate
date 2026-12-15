"use client";

import type { ReactNode } from "react";
import {
  ChatTool,
  ChatToolArgs,
  ChatToolContent,
  ChatToolError,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { useChatAudience } from "./chat-audience";
import {
  presentationOf,
  stepStateOf,
  type ToolPresentation,
  type ToolStep,
  type ToolWords,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";

/*
 * A foreground tool call that is neither a question (`question-part.tsx`)
 * nor an approval (`approval-part.tsx`): a card that says in a sentence what
 * the tool does or did, with its preview in words when opened. Inputs and
 * outputs come from the model and the tool, so they are only ever shown as
 * plain text React escapes, and never as raw JSON.
 */

export interface ToolPartData {
  type: string;
  toolCallId: string;
  toolName?: string;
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
  | "output-error";

function cardStateOf(part: ToolPartData): CardState {
  switch (part.state) {
    case "input-streaming":
      return "input-streaming";
    case "output-available":
      return "output-available";
    case "output-error":
    case "output-denied":
      return "output-error";
    default:
      return "input-available";
  }
}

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

/** The card's body in words: the preview, then a failure's message. */
function detailsOf(
  part: ToolPartData,
  presentation: ToolPresentation,
  words: ToolWords,
): ReactNode {
  const preview =
    part.state === "input-streaming"
      ? undefined
      : presentation.preview?.(stepOf(part), words);
  const error =
    part.state === "output-error" && part.errorText ? (
      <ChatToolError>{part.errorText}</ChatToolError>
    ) : null;
  if (!(preview || error)) {
    return null;
  }
  return (
    <>
      {preview ? (
        <ChatToolArgs>
          <div className="flex flex-col gap-1 rounded-lg bg-surface-secondary px-3 py-2.5 text-sm">
            <span className="font-medium text-pretty wrap-break-word">
              {preview.title}
            </span>
            {preview.body ? (
              <span className="whitespace-pre-wrap text-pretty wrap-break-word text-muted-foreground">
                {preview.body}
              </span>
            ) : null}
          </div>
        </ChatToolArgs>
      ) : null}
      {error}
    </>
  );
}

export function ToolPart({ part }: { part: ToolPartData }) {
  const words = useToolWords();
  const state = cardStateOf(part);
  const name = toolNameOf(part);
  const audience = useChatAudience();
  const presentation = presentationOf(name, audience);
  const Icon = presentation.icon;
  // A viewer of a share reads that a step failed from its label; the
  // projection's error text is not in their language.
  const details = detailsOf(
    audience === "shared" ? { ...part, errorText: undefined } : part,
    presentation,
    words,
  );

  return (
    <ChatTool
      state={state}
      // A snapshot is still: a call it caught running does not shimmer.
      active={audience === "shared" ? false : undefined}
      data-tool={name}
      className="max-w-xl"
    >
      <ChatToolTrigger>
        <ChatToolStatusIcon>
          {state === "input-available" || state === "input-streaming" ? (
            <Icon />
          ) : undefined}
        </ChatToolStatusIcon>
        <span className="min-w-0 truncate">
          {presentation.label(stepOf(part), words)}
        </span>
      </ChatToolTrigger>
      {details ? <ChatToolContent>{details}</ChatToolContent> : null}
    </ChatTool>
  );
}

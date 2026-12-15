"use client";

import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  ChatTool,
  ChatToolArgs,
  ChatToolContent,
  ChatToolError,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { TextShimmer } from "@/components/ui/text-shimmer";
import {
  TraceCollapsibleContent,
  traceCollapsibleTriggerClassName,
} from "@/components/ui/trace";
import { Link } from "@/i18n/navigation";
import { useChatAudience } from "./chat-audience";
import { ToolLinkRow } from "./tool-link";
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

/**
 * The card's body in words: the preview, then a failure's message, then
 * the presentation's link (not in someone else's chat: it would lead to
 * the viewer's own page).
 */
function detailsOf(
  part: ToolPartData,
  presentation: ToolPresentation,
  words: ToolWords,
  readOnly: boolean,
): ReactNode {
  const preview =
    part.state === "input-streaming"
      ? undefined
      : presentation.preview?.(stepOf(part), words);
  const error =
    part.state === "output-error" && part.errorText ? (
      <ChatToolError>{part.errorText}</ChatToolError>
    ) : null;
  const link = readOnly ? undefined : presentation.link?.(stepOf(part), words);
  if (!(preview || error || link)) {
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
      {link ? <ToolLinkRow link={link} /> : null}
    </>
  );
}

/**
 * A quiet tool's call (`ToolPresentation.quiet`): one line in the style of
 * "Thought for …", which opens to what the call was about, in words, and
 * the way to the page that manages it. No card.
 */
function QuietToolLine({
  part,
  name,
  presentation,
  words,
  readOnly,
  still,
}: {
  part: ToolPartData;
  name: string;
  presentation: ToolPresentation;
  words: ToolWords;
  readOnly: boolean;
  /** A snapshot: a call it caught running does not shimmer. */
  still: boolean;
}) {
  const step = stepOf(part);
  const label = presentation.label(step, words);
  const running = step.state === "running";
  const preview = running ? undefined : presentation.preview?.(step, words);
  const error =
    part.state === "output-error" && part.errorText ? part.errorText : null;
  if (!(preview || error)) {
    return (
      <p
        data-slot="tool-line"
        data-tool={name}
        className="flex min-h-8 items-center font-medium text-sm"
      >
        {running && !still ? <TextShimmer>{label}</TextShimmer> : label}
      </p>
    );
  }
  const link = readOnly ? undefined : presentation.link?.(step, words);
  return (
    <Collapsible data-slot="tool-line" data-tool={name} className="max-w-xl">
      <CollapsibleTrigger
        className={cn(traceCollapsibleTriggerClassName, "text-foreground")}
      >
        <span className="min-w-0 truncate">{label}</span>
        <ChevronRightIcon
          aria-hidden
          className="pointer-events-none size-3.5 shrink-0 text-muted-foreground transition duration-250 group-aria-expanded/collapsible-trigger:rotate-90 motion-reduce:transition-none rtl:-scale-x-100"
        />
      </CollapsibleTrigger>
      <TraceCollapsibleContent className="ms-1 mt-1 mb-2 border-separator border-s-2 py-0.5 ps-3 text-foreground">
        {preview ? (
          <span className="text-pretty wrap-anywhere">{preview.title}</span>
        ) : null}
        {error ? (
          <span className="block text-muted-foreground">{error}</span>
        ) : null}
        {link ? (
          <>
            {" "}
            <Link
              href={link.href}
              data-slot="tool-link"
              className="rounded-md text-muted-foreground text-xs underline decoration-separator-tertiary underline-offset-4 outline-none transition-colors duration-150 hover:text-foreground hover:decoration-muted-foreground focus-visible:focus-ring"
            >
              {link.label}
            </Link>
          </>
        ) : null}
      </TraceCollapsibleContent>
    </Collapsible>
  );
}

export function ToolPart({
  part,
  readOnly = false,
}: {
  part: ToolPartData;
  /** Someone else's chat: no links to the viewer's own pages. */
  readOnly?: boolean;
}) {
  const words = useToolWords();
  const state = cardStateOf(part);
  const name = toolNameOf(part);
  const audience = useChatAudience();
  const presentation = presentationOf(name, audience);
  // A viewer of a share reads that a step failed from its label; the
  // projection's error text is not in their language.
  const shown =
    audience === "shared" ? { ...part, errorText: undefined } : part;
  if (presentation.quiet) {
    return (
      <QuietToolLine
        part={shown}
        name={name}
        presentation={presentation}
        words={words}
        readOnly={readOnly}
        still={audience === "shared"}
      />
    );
  }
  const Icon = presentation.icon;
  const details = detailsOf(shown, presentation, words, readOnly);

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

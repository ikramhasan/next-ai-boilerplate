"use client";

import { cn } from "cn";
import type { ReactNode } from "react";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { useChatAudience } from "./chat-audience";
import { ToolLinkRow } from "./tool-link";
import {
  type ApprovalDetail,
  presentationOf,
  stepStateOf,
  type ToolCode,
  type ToolLink,
  type ToolPreview,
  type ToolStep,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";
import { ToolRow } from "./tool-row";
import { visibleCode } from "./visible-code";

/*
 * A foreground tool call that is not waiting for the user (a question or
 * an approval waits in the composer's tray, `chat-tray.tsx`): one row, like
 * every other step of the answer (`tool-row.tsx`), whose label says what
 * the tool did. It opens onto the call in words (`preview`), a failure's
 * message and the way to manage what it did. Inputs and outputs come from
 * the model and the tool, so they are only ever plain text React escapes,
 * never raw JSON.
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

export function stepOfPart(part: ToolPartData): ToolStep<unknown, unknown> {
  return {
    state: stepStateOf(part),
    input:
      typeof part.input === "object" && part.input !== null
        ? part.input
        : undefined,
    output: part.output,
  };
}

/** One argument of an action: its name and its value. */
function ApprovalField({
  field,
  full,
}: {
  field: ApprovalDetail["fields"][number];
  full: boolean;
}) {
  const { t } = useToolWords();
  return (
    <div className="contents">
      <dt
        className={cn(
          "max-w-36 text-muted-foreground",
          full ? "wrap-anywhere" : "truncate",
        )}
      >
        {field.label}
      </dt>
      <dd
        className={cn(
          "min-w-0 text-pretty [overflow-wrap:anywhere] text-foreground",
          full ? "whitespace-pre-wrap" : "line-clamp-3",
        )}
        data-replay={field.secret ? "hide" : undefined}
        title={field.masked || full ? undefined : field.value}
      >
        {field.masked ? (
          <span className="text-muted-foreground">
            <span aria-hidden>{field.value}</span>
            <span className="sr-only">{t("hidden")}</span>
          </span>
        ) : (
          field.value
        )}
      </dd>
    </div>
  );
}

/** The actions of an approval in words, each with its arguments. */
export function ApprovalDetails({
  details,
  full = false,
}: {
  details: readonly ApprovalDetail[];
  /** Nothing cut: the request someone is deciding on. */
  full?: boolean;
}) {
  const { t } = useToolWords();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {details.map((detail) => (
        <div key={detail.key} className="flex min-w-0 flex-col gap-1">
          {details.length > 1 ? (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-pretty wrap-break-word text-foreground">
                {detail.title}
              </span>
              {detail.subtitle ? (
                <span className="text-xs text-muted-foreground">
                  {detail.subtitle}
                </span>
              ) : null}
            </div>
          ) : null}
          {detail.fields.length > 0 ? (
            <dl className="grid min-w-0 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-0.5">
              {detail.fields.map((field) => (
                <ApprovalField key={field.key} field={field} full={full} />
              ))}
            </dl>
          ) : null}
          {detail.more > 0 ? (
            <span className="text-xs text-muted-foreground">
              {t("moreDetails", { count: detail.more })}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** A call's preview in words: its title, and a body under it. */
export function PreviewText({
  preview,
  full = false,
}: {
  preview: ToolPreview;
  /** Nothing cut: the request someone is deciding on. */
  full?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-pretty wrap-anywhere text-foreground">
        {visibleCode(preview.title)}
      </span>
      {preview.body ? (
        <span
          className={cn(
            "whitespace-pre-wrap text-pretty wrap-break-word",
            !full && "line-clamp-6",
          )}
        >
          {visibleCode(preview.body)}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The code a call runs. Lines wrap: someone deciding whether to run it must
 * not miss what a long line holds past the edge.
 */
export function ToolCodeBlock({
  code: { code, language },
  className,
}: {
  code: ToolCode;
  className?: string;
}) {
  const lines = useHighlightedCode(visibleCode(code), language);
  return (
    <CodeBlock className="shrink-0">
      <CodeBlockActions>
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
      <CodeBlockContent
        wrap
        className={cn("data-wrap:wrap-anywhere", className)}
      >
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** What a settled row opens to, in order; null when it has nothing. */
export function rowBody({
  code,
  preview,
  details,
  description,
  error,
  link,
}: {
  code?: ToolCode;
  preview?: ToolPreview;
  details?: readonly ApprovalDetail[];
  description?: string;
  error?: string | null;
  link?: ToolLink;
}): ReactNode {
  const shownDetails = details?.filter(
    (detail) => detail.fields.length > 0 || details.length > 1,
  );
  if (
    !(code || preview || shownDetails?.length || description || error || link)
  ) {
    return null;
  }
  return (
    <>
      {description ? (
        <p className="whitespace-pre-wrap text-pretty wrap-break-word">
          {description}
        </p>
      ) : null}
      {code ? <ToolCodeBlock code={code} className="max-h-96" /> : null}
      {preview ? <PreviewText preview={preview} /> : null}
      {shownDetails?.length ? <ApprovalDetails details={shownDetails} /> : null}
      {error ? <p className="wrap-break-word">{error}</p> : null}
      {link ? <ToolLinkRow link={link} /> : null}
    </>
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
  const name = toolNameOf(part);
  const audience = useChatAudience();
  const presentation = presentationOf(name, audience);
  const step = stepOfPart(part);
  const running = step.state === "running";
  return (
    <ToolRow
      tool={name}
      state={step.state}
      label={presentation.label(step, words)}
      detail={presentation.detail?.(step, words)}
      failed={step.state === "error"}
      // A snapshot is still: a call it caught running does not shimmer.
      live={running && audience === "owner"}
    >
      {running
        ? rowBody({
            code:
              part.state === "input-streaming"
                ? undefined
                : presentation.code?.(step),
          })
        : rowBody({
            code: presentation.code?.(step),
            preview: presentation.preview?.(step, words),
            // A viewer of a share reads that a step failed from its label;
            // the projection's error text is not in their language.
            error:
              audience === "owner" && part.state === "output-error"
                ? part.errorText
                : null,
            link: readOnly ? undefined : presentation.link?.(step, words),
          })}
    </ToolRow>
  );
}

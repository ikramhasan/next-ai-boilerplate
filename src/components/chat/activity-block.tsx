"use client";

import { CircleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  Reasoning,
  ReasoningContent,
  ReasoningIndicator,
  ReasoningLabel,
  ReasoningLoader,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/ui/reasoning";
import { Spinner } from "@/components/ui/spinner";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { useChatAudience } from "./chat-audience";
import { type ReasoningTimes, useReasoningTimes } from "./message-parts";
import { formatThinkingDuration } from "./thinking-duration";
import type { ToolPartData } from "./tool-part";
import {
  type ChatAudience,
  presentationOf,
  stepStateOf,
  type ToolStep,
  type ToolWords,
  toolNameOf,
  useToolWords,
} from "./tool-presentation";

/*
 * Everything the model did on its own in one answer, folded into a single
 * "Thought for …" block at the top of the message: every reasoning part and
 * every background tool call (`tool-presentation.ts`), in the order they
 * happened, across all of the answer's steps. Foreground tools and the text
 * stay in the message below it.
 *
 * Background tools are one quiet line each (icon, a sentence, an optional
 * short fact), never their input or output. The label says "Thinking" while
 * the model reasons, what a running tool is doing, then "Thought for <the
 * summed reasoning time>".
 */

export type ActivityItem =
  | {
      kind: "reasoning";
      key: string;
      text: string;
      streaming: boolean;
      /** The server's measurement, once the turn has ended. */
      recordedMs: number | null | undefined;
    }
  | { kind: "tool"; key: string; part: ToolPartData };

type ReasoningItem = Extract<ActivityItem, { kind: "reasoning" }>;

function sumMeasured(
  times: ReasoningTimes["times"] | undefined,
  reasoning: readonly ReasoningItem[],
): number | undefined {
  let total = 0;
  let known = false;
  for (const item of reasoning) {
    const entry = times?.get(item.key);
    if (entry?.end) {
      total += entry.end - entry.start;
      known = true;
    }
  }
  return known ? total : undefined;
}

/** Start the clock on reasoning that streams, stop it on reasoning that ended. */
function markTimes(
  times: ReasoningTimes["times"],
  reasoning: readonly ReasoningItem[],
  measuring: boolean,
) {
  for (const item of reasoning) {
    const entry = times.get(item.key);
    if (item.streaming) {
      if (!entry && measuring) {
        times.set(item.key, { start: Date.now() });
      }
    } else if (entry && !entry.end) {
      entry.end = Date.now();
    }
  }
}

/**
 * Total thinking time: the server's numbers once the turn has ended, else
 * what this tab measured while the reasoning streamed.
 */
function useThinkingMs(
  reasoning: readonly ReasoningItem[],
): number | undefined {
  const context = useReasoningTimes();
  const [measured, setMeasured] = useState(() =>
    sumMeasured(context?.times, reasoning),
  );

  useEffect(() => {
    const times = context?.times;
    if (!times) {
      return;
    }
    markTimes(times, reasoning, context.measuring());
    setMeasured(sumMeasured(times, reasoning));
  }, [context, reasoning]);

  const recorded = reasoning
    .map((item) => item.recordedMs)
    .filter((ms): ms is number => typeof ms === "number");
  if (recorded.length > 0) {
    return recorded.reduce((sum, ms) => sum + ms, 0);
  }
  return measured;
}

function stepOf(part: ToolPartData): ToolStep<unknown, unknown> {
  return {
    state: stepStateOf(part),
    input:
      typeof part.input === "object" && part.input !== null
        ? (part.input as Partial<unknown>)
        : undefined,
    output: part.output,
  };
}

function ToolLine({ part }: { part: ToolPartData }) {
  const audience = useChatAudience();
  const words = useToolWords();
  const presentation = presentationOf(toolNameOf(part), audience);
  const step = stepOf(part);
  const label = presentation.label(step, words);
  const detail = presentation.detail?.(step, words);
  const Icon = presentation.icon;
  // A snapshot is still: a step it caught running does not spin.
  const live = step.state === "running" && audience === "owner";
  let mark = <Icon />;
  if (live) {
    mark = <Spinner color="current" />;
  } else if (step.state === "error") {
    mark = <CircleAlertIcon className="text-danger" />;
  }
  return (
    <div
      data-slot="activity-tool"
      data-state={step.state}
      className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
    >
      <span
        aria-hidden="true"
        className="flex size-4 shrink-0 items-center justify-center [&>svg]:size-3.5"
      >
        {mark}
      </span>
      <span className="min-w-0 truncate">
        {live ? <TextShimmer>{label}</TextShimmer> : label}
      </span>
      {detail ? (
        <span className="shrink-0 text-xs text-muted-foreground/80 tabular-nums">
          {detail}
        </span>
      ) : null}
    </div>
  );
}

/** The closed label when there was no reasoning, only tools. */
function toolsSummary(
  tools: readonly ToolPartData[],
  audience: ChatAudience,
  words: ToolWords,
): string {
  const [only] = tools;
  if (tools.length === 1 && only) {
    return presentationOf(toolNameOf(only), audience).label(
      stepOf(only),
      words,
    );
  }
  return words.t("usedTools", { count: tools.length });
}

export function ActivityBlock({
  items,
  active,
  stopped,
}: {
  items: readonly ActivityItem[];
  /** The model is working in this block right now. */
  active: boolean;
  /** The answer was stopped. */
  stopped: boolean;
}) {
  const reasoning = items.filter(
    (item): item is ReasoningItem => item.kind === "reasoning",
  );
  const tools = items.flatMap((item) =>
    item.kind === "tool" ? [item.part] : [],
  );
  const thinkingMs = useThinkingMs(reasoning);
  const audience = useChatAudience();
  const words = useToolWords();
  const tThinking = useTranslations("chat.thinking");
  const locale = useLocale();
  const last = items.at(-1);
  const runningTool =
    active && last?.kind === "tool" && stepStateOf(last.part) === "running"
      ? last.part
      : null;
  const visible = items.filter(
    (item) => item.kind === "tool" || item.text.trim().length > 0,
  );
  const [onlyReasoning] = reasoning;

  let status: "streaming" | "stopped" | "complete" = "complete";
  if (active) {
    status = "streaming";
  } else if (stopped) {
    status = "stopped";
  }

  return (
    <Reasoning
      status={status}
      duration={
        thinkingMs === undefined
          ? undefined
          : formatThinkingDuration(thinkingMs, tThinking, locale)
      }
      data-slot="activity"
    >
      <ReasoningTrigger>
        <ReasoningLoader />
        <ReasoningLabel>
          {({ defaultChildren }) => {
            if (runningTool) {
              return (
                <TextShimmer>
                  {presentationOf(toolNameOf(runningTool), audience).label(
                    stepOf(runningTool),
                    words,
                  )}
                </TextShimmer>
              );
            }
            if (status === "complete" && reasoning.length === 0) {
              return toolsSummary(tools, audience, words);
            }
            return defaultChildren;
          }}
        </ReasoningLabel>
        <ReasoningIndicator />
      </ReasoningTrigger>
      <ReasoningContent>
        {tools.length === 0 && reasoning.length === 1 && onlyReasoning ? (
          <ReasoningText>{onlyReasoning.text}</ReasoningText>
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            {visible.map((item) =>
              item.kind === "reasoning" ? (
                <ReasoningText key={item.key}>{item.text}</ReasoningText>
              ) : (
                <ToolLine key={item.key} part={item.part} />
              ),
            )}
          </div>
        )}
      </ReasoningContent>
    </Reasoning>
  );
}

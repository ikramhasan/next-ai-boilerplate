"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { useLastShown } from "@/hooks/use-last-shown";
import { SAVE_FILE_TOOL } from "@/lib/ai/tools/schemas";
import { useChatAudience } from "./chat-audience";
import { useChatTray } from "./chat-tray";
import { percentFormat } from "./intl-formats";
import { useReasoningTimes } from "./message-parts";
import { SiteIcon } from "./message-sources";
import { sourcesOf } from "./sources";
import {
  formatThinkingDuration,
  markTimes,
  sumMeasured,
} from "./thinking-duration";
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
import { ToolRow, ToolRowStep } from "./tool-row";

/*
 * What the model did on its own between two things it said: a run of
 * reasoning and background tool calls (`tool-presentation.ts`), shown as
 * one row where it happened in the answer (`message-body.tsx` cuts the
 * answer into these runs). Nothing is moved: an answer that thinks, writes,
 * searches and writes again shows a row, text, a row, text.
 *
 * The label says what the run was: "Thought for 4s" when it only thought,
 * the tool's own sentence for one call, "Searched the web" for web lookups,
 * "Saved 1 file" for saved files,
 * "Used 3 tools" for a mix. While the model works in it, it names the step
 * running now. Opened, it lists the steps in order; a search opens again
 * onto the pages it found. Never a tool's raw input or output.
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

const WEB_TOOLS: ReadonlySet<string> = new Set(["searchWeb", "readWebPage"]);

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
  const lastShown = useLastShown();
  const shownAt = useEffectEvent(() => lastShown.current);

  useEffect(() => {
    const times = context?.times;
    if (!times) {
      return;
    }
    markTimes(times, reasoning, context.measuring(), shownAt());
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

/** The pages a finished search found, as links. */
function SearchResults({ part }: { part: ToolPartData }) {
  const sources = sourcesOf([part]);
  if (sources.length === 0) {
    return null;
  }
  return (
    <ul className="flex min-w-0 flex-col gap-1.5">
      {sources.map((source) => (
        <li key={source.key} className="min-w-0">
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-2 rounded-md text-sm no-underline outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring"
          >
            <SiteIcon source={source} className="size-4 text-[9px]" />
            <span className="min-w-0 truncate text-foreground/86">
              {source.title}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {source.domain}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** What a background call opens to on its own: a search's pages. */
function stepBody(part: ToolPartData): ReactNode {
  if (part.state !== "output-available") {
    return null;
  }
  return toolNameOf(part) === "searchWeb" ? (
    <SearchResults part={part} />
  ) : null;
}

function ToolStepLine({
  part,
  active,
}: {
  part: ToolPartData;
  active: boolean;
}) {
  const audience = useChatAudience();
  const words = useToolWords();
  const presentation = presentationOf(toolNameOf(part), audience);
  const step = stepOf(part);
  const Icon = presentation.icon;
  return (
    <ToolRowStep
      tool={toolNameOf(part)}
      icon={<Icon />}
      label={presentation.label(step, words)}
      detail={presentation.detail?.(step, words)}
      state={step.state}
      // A snapshot is still: a step it caught running does not spin.
      live={active && step.state === "running" && audience === "owner"}
    >
      {stepBody(part)}
    </ToolRowStep>
  );
}

/** Only saved files: counted in the label, one included, named inside. */
function savesFiles(tools: readonly ToolPartData[]): boolean {
  return (
    tools.length > 0 &&
    tools.every((part) => toolNameOf(part) === SAVE_FILE_TOOL)
  );
}

/** The closed label of a run with tool calls, once it has ended. */
function toolsLabel(
  tools: readonly ToolPartData[],
  audience: ChatAudience,
  words: ToolWords,
): { label: string; detail?: string; failed: boolean } {
  const states = tools.map((part) => stepStateOf(part));
  const allFailed = states.every((state) => state === "error");
  if (savesFiles(tools)) {
    const failed = states.filter((state) => state === "error").length;
    return {
      label: allFailed
        ? words.t("saveFilesFailed", { count: failed })
        : words.t("savedFiles", { count: tools.length - failed }),
      detail:
        failed > 0 && !allFailed
          ? words.t("failedCount", { count: failed })
          : undefined,
      failed: allFailed,
    };
  }
  const [only] = tools;
  if (tools.length === 1 && only) {
    const presentation = presentationOf(toolNameOf(only), audience);
    const step = stepOf(only);
    return {
      label: presentation.label(step, words),
      detail: presentation.detail?.(step, words),
      failed: step.state === "error",
    };
  }
  if (tools.every((part) => WEB_TOOLS.has(toolNameOf(part)))) {
    return {
      label: words.t("searchWeb", { state: allFailed ? "error" : "done" }),
      failed: allFailed,
    };
  }
  return {
    label: words.t("usedTools", { count: tools.length }),
    failed: allFailed,
  };
}

/** How far a server says it is with the call that runs now. */
function useProgress(
  active: boolean,
  last: ActivityItem | undefined,
): string | undefined {
  const locale = useLocale();
  const progress = useChatTray()?.progress;
  const percent =
    active && last?.kind === "tool"
      ? progress?.get(last.part.toolCallId)
      : undefined;
  return percent === undefined
    ? undefined
    : percentFormat(locale).format(percent / 100);
}

export function ActivityBlock({
  items,
  active,
}: {
  items: readonly ActivityItem[];
  /** The model is working in this run right now. */
  active: boolean;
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
  const tMessage = useTranslations("chat.message");
  const tThinking = useTranslations("chat.thinking");
  const tReasoning = useTranslations("ui.reasoning");
  const locale = useLocale();
  const visible = items.filter(
    (item) => item.kind === "tool" || item.text.trim().length > 0,
  );
  const last = items.at(-1);
  const progress = useProgress(active, last);
  const live = active && audience === "owner";

  let label: ReactNode;
  let detail: string | undefined;
  let failed = false;
  if (active && last?.kind === "tool") {
    label = presentationOf(toolNameOf(last.part), audience).label(
      stepOf(last.part),
      words,
    );
  } else if (active) {
    label = tMessage("thinking");
  } else if (tools.length > 0) {
    ({ label, detail, failed } = toolsLabel(tools, audience, words));
  } else if (thinkingMs === undefined) {
    label = tReasoning("thoughtForAFewSeconds");
  } else {
    const duration = formatThinkingDuration(thinkingMs, tThinking, locale);
    label = tReasoning.rich("thoughtFor", { duration: () => duration });
  }

  // One call alone opens to its own content (a search's pages; a saved file
  // to its name, like several); thinking
  // alone to its text; anything else to the steps in order.
  const [onlyTool] = tools;
  let body: ReactNode = null;
  if (visible.length === 0) {
    body = null;
  } else if (
    reasoning.length === 0 &&
    tools.length === 1 &&
    onlyTool &&
    !savesFiles(tools)
  ) {
    body = stepBody(onlyTool);
  } else {
    body = visible.map((item) =>
      item.kind === "reasoning" ? (
        <p
          key={item.key}
          className="text-sm whitespace-pre-wrap wrap-break-word text-muted-foreground"
        >
          {item.text.trim()}
        </p>
      ) : (
        <ToolStepLine key={item.key} part={item.part} active={active} />
      ),
    );
  }

  return (
    <ToolRow
      slot="activity"
      label={label}
      detail={active ? progress : detail}
      failed={failed}
      live={live}
      state={active ? "running" : "done"}
      tool={
        reasoning.length === 0 && onlyTool ? toolNameOf(onlyTool) : undefined
      }
    >
      {body}
    </ToolRow>
  );
}

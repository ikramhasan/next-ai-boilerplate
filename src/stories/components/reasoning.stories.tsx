import { CheckIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Reasoning,
  ReasoningContent,
  ReasoningDuration,
  ReasoningIndicator,
  ReasoningLabel,
  ReasoningLoader,
  type ReasoningStatus,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/ui/reasoning";
import { Spinner } from "@/components/ui/spinner";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";

const TICK_MS = 100;

// Counts 100ms ticks up to `total`, then stops. `replay` starts over and
// changes `run`, which the stories use as a key to remount the Reasoning.
function useTicker(total: number) {
  const [tick, setTick] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (tick >= total) {
      return;
    }
    const timer = setTimeout(() => setTick((value) => value + 1), TICK_MS);
    return () => clearTimeout(timer);
  }, [tick, total]);

  return {
    tick,
    run,
    replay: () => {
      setTick(0);
      setRun((value) => value + 1);
    },
  };
}

// The first `count` words of `words`, as the streamed text so far.
function streamed(words: readonly string[], count: number) {
  return words.slice(0, Math.max(0, count)).join(" ");
}

function ReplayButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="tertiary" onClick={onClick}>
      <RotateCcwIcon />
      Replay
    </Button>
  );
}

const THINKING_WORDS =
  "The user wants the headline changes in Tailwind CSS v4.0. I will read the release post, then the upgrade guide, and summarize both.".split(
    " ",
  );

// Text starts after 0.6s, one word per tick; the run completes at 3s.
const TEXT_START = 6;
const TEXT_END = TEXT_START + THINKING_WORDS.length;

function useThinking() {
  const ticker = useTicker(TEXT_END);
  const text = streamed(THINKING_WORDS, ticker.tick - TEXT_START);
  const status: ReasoningStatus =
    ticker.tick < TEXT_END ? "streaming" : "complete";
  return { ...ticker, text, status };
}

function UsageStory() {
  const { text, status, run, replay } = useThinking();
  return (
    <div className="flex w-full flex-col items-start gap-6">
      <Reasoning key={run} status={status} duration="3s">
        <ReasoningTrigger />
        <ReasoningContent>
          <ReasoningText>{text}</ReasoningText>
        </ReasoningContent>
      </Reasoning>
      <ReplayButton onClick={replay} />
    </div>
  );
}

function StatusStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <Reasoning status="stopped" duration="5s">
        <ReasoningTrigger />
        <ReasoningContent>
          <ReasoningText>
            The user wants the headline changes in Tailwind CSS v4.0. The
            release post covers the new engine and
          </ReasoningText>
        </ReasoningContent>
      </Reasoning>
      <Reasoning status="error" defaultOpen>
        <ReasoningTrigger />
        <ReasoningContent>
          <ReasoningText>
            The user wants the headline changes in Tailwind CSS v4.0. I will
            read the release post first, then
          </ReasoningText>
        </ReasoningContent>
      </Reasoning>
    </div>
  );
}

function CustomLoaderStory() {
  const { text, status, run, replay } = useThinking();
  return (
    <div className="flex w-full flex-col items-start gap-6">
      <Reasoning key={`sparkle-${run}`} status={status} duration="3s">
        <ReasoningTrigger>
          <ReasoningLoader variant="sparkle" />
          <ReasoningLabel />
          <ReasoningIndicator />
        </ReasoningTrigger>
        <ReasoningContent>
          <ReasoningText>{text}</ReasoningText>
        </ReasoningContent>
      </Reasoning>
      <Reasoning key={`spinner-${run}`} status={status} duration="3s">
        <ReasoningTrigger>
          <ReasoningLoader>
            <Spinner size="sm" color="current" />
          </ReasoningLoader>
          <ReasoningLabel />
          <ReasoningIndicator />
        </ReasoningTrigger>
        <ReasoningContent>
          <ReasoningText>{text}</ReasoningText>
        </ReasoningContent>
      </Reasoning>
      <ReplayButton onClick={replay} />
    </div>
  );
}

// The AI SDK's UI message shape (`ai` isn't installed; this mirrors it).
type UIMessagePart =
  | { type: "reasoning"; text: string; state: "streaming" | "done" }
  | { type: "text"; text: string; state: "streaming" | "done" };

interface UIMessage {
  id: string;
  role: "user" | "assistant";
  parts: UIMessagePart[];
  // Sent by the server, and the outcome recorded in `onFinish`.
  metadata?: { duration?: string; outcome?: "stopped" | "error" };
}

const QUESTION = "What are the headline changes in Tailwind CSS v4.0?";
const REASONING_WORDS =
  "The user wants the headline changes in Tailwind CSS v4.0. The release post covers the new engine and CSS-first configuration, so I will summarize both.".split(
    " ",
  );
const ANSWER_WORDS =
  "Tailwind CSS v4.0 ships a faster engine, CSS-first configuration with @theme, and automatic content detection.".split(
    " ",
  );

const REASONING_START = 13;
const REASONING_END = REASONING_START + REASONING_WORDS.length;
const ANSWER_END = REASONING_END + ANSWER_WORDS.length;

const seconds = (ticks: number) =>
  `${Math.max(1, Math.round((ticks * TICK_MS) / 1000))}s`;

// What `useChat` would hold after `tick` ticks. A stop freezes the parts
// where they were (the reasoning part stays at "streaming") and records the
// outcome in the metadata, as `onFinish` would.
function assistantMessage(tick: number, stoppedAt: number | null): UIMessage {
  const at = stoppedAt ?? tick;
  const reasoningDone = at >= REASONING_END;
  const parts: UIMessagePart[] = [
    {
      type: "reasoning",
      text: streamed(REASONING_WORDS, at - REASONING_START),
      state: reasoningDone ? "done" : "streaming",
    },
  ];
  if (reasoningDone) {
    parts.push({
      type: "text",
      text: streamed(ANSWER_WORDS, at - REASONING_END),
      state: at >= ANSWER_END ? "done" : "streaming",
    });
  }
  return {
    id: "assistant-1",
    role: "assistant",
    parts,
    metadata:
      stoppedAt === null
        ? { duration: reasoningDone ? seconds(REASONING_END) : undefined }
        : { duration: seconds(stoppedAt), outcome: "stopped" },
  };
}

function toStatus(
  message: UIMessage,
  state: "streaming" | "done",
): ReasoningStatus {
  if (message.metadata?.outcome) {
    return message.metadata.outcome;
  }
  return state === "streaming" ? "streaming" : "complete";
}

type Block =
  | {
      kind: "reasoning";
      key: string;
      parts: Extract<UIMessagePart, { type: "reasoning" }>[];
    }
  | { kind: "text"; key: string; text: string };

// Joins each run of consecutive reasoning parts into one block.
function toBlocks(message: UIMessage) {
  const blocks: Block[] = [];
  message.parts.forEach((part, index) => {
    const last = blocks.at(-1);
    if (part.type === "text") {
      blocks.push({ kind: "text", key: `text-${index}`, text: part.text });
    } else if (last?.kind === "reasoning") {
      last.parts.push(part);
    } else {
      blocks.push({
        kind: "reasoning",
        key: `reasoning-${index}`,
        parts: [part],
      });
    }
  });
  return blocks;
}

function AssistantMessage({ message }: { message: UIMessage }) {
  return (
    <div className="flex flex-col gap-2">
      {toBlocks(message).map((block) => {
        if (block.kind === "text") {
          return block.text ? (
            <p key={block.key} className="text-sm">
              {block.text}
            </p>
          ) : null;
        }
        const state = block.parts.at(-1)?.state ?? "done";
        return (
          <Reasoning
            key={block.key}
            status={toStatus(message, state)}
            duration={message.metadata?.duration}
          >
            <ReasoningTrigger />
            <ReasoningContent>
              <ReasoningText>
                {block.parts.map((part) => part.text).join("\n\n")}
              </ReasoningText>
            </ReasoningContent>
          </Reasoning>
        );
      })}
    </div>
  );
}

function WithAiSdkStory() {
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  const { tick, run, replay } = useTicker(stoppedAt ?? ANSWER_END);
  const message = assistantMessage(tick, stoppedAt);
  const isStreaming = stoppedAt === null && tick < ANSWER_END;

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={!isStreaming}
          onClick={() => setStoppedAt(tick)}
        >
          Stop
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onClick={() => {
            setStoppedAt(null);
            replay();
          }}
        >
          <RotateCcwIcon />
          Replay
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{QUESTION}</p>
      </div>
      <AssistantMessage key={run} message={message} />
    </div>
  );
}

const STEPS = [
  { title: "Read app/signup/actions.ts", fails: false },
  { title: "Ran the type check", fails: true },
  { title: "Fixed the type error in signup-form.tsx", fails: false },
  { title: "Ran the signup tests", fails: false },
] as const;
const STEP_TICKS = 10;

// Agent steps from Trace inside Reasoning, with a "Working" label. The block
// stays open when done (`collapseDelay={Infinity}`).
function ChainOfThoughtStory() {
  const { tick, run, replay } = useTicker(STEPS.length * STEP_TICKS);
  const current = Math.floor(tick / STEP_TICKS);
  const status: ReasoningStatus =
    current < STEPS.length ? "streaming" : "complete";

  return (
    <div className="flex w-full flex-col items-start gap-6">
      <Reasoning
        key={run}
        status={status}
        duration={seconds(STEPS.length * STEP_TICKS)}
        collapseDelay={Number.POSITIVE_INFINITY}
      >
        <ReasoningTrigger>
          <ReasoningLoader />
          <ReasoningLabel>
            {({ isStreaming, status: runStatus, defaultChildren }) => {
              if (isStreaming) {
                return <TextShimmer>Working</TextShimmer>;
              }
              if (runStatus !== "complete") {
                return defaultChildren;
              }
              return (
                <>
                  Worked for <ReasoningDuration />
                </>
              );
            }}
          </ReasoningLabel>
          <ReasoningIndicator />
        </ReasoningTrigger>
        <ReasoningContent>
          <Trace>
            {STEPS.map((step, index) => {
              if (index > current) {
                return null;
              }
              if (index === current) {
                return (
                  <TraceLine key={step.title} status="running">
                    <TraceIcon>
                      <Spinner />
                    </TraceIcon>
                    <TraceTitle>{step.title}</TraceTitle>
                  </TraceLine>
                );
              }
              return (
                <TraceLine
                  key={step.title}
                  status={step.fails ? "error" : undefined}
                >
                  <TraceIcon>
                    {step.fails ? <XIcon /> : <CheckIcon />}
                  </TraceIcon>
                  <TraceTitle>{step.title}</TraceTitle>
                </TraceLine>
              );
            })}
            {STEPS.slice(current + 1).map((step) => (
              <TraceLine key={step.title} status="pending">
                <TraceIcon />
                <TraceTitle>{step.title}</TraceTitle>
              </TraceLine>
            ))}
          </Trace>
        </ReasoningContent>
      </Reasoning>
      <ReplayButton onClick={replay} />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A collapsible block that shows the model's thinking: it opens when the first text streams in and collapses when the run is done.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description:
        '`status="streaming"` while the model thinks, then “Thought for 3s” and an automatic collapse after 1s.',
      render: UsageStory,
    },
    {
      name: "Status",
      description:
        "A stopped run and a failed one keep the open state they had.",
      render: StatusStory,
    },
    {
      name: "Custom loader",
      description: "A sparkle Loader, and a Spinner passed as children.",
      render: CustomLoaderStory,
    },
    {
      name: "With AI SDK",
      description:
        "A simulated `useChat` message: each run of reasoning parts is one Reasoning, its status read from the last part's state, and Stop records the outcome in the message metadata.",
      render: WithAiSdkStory,
    },
    {
      name: "Chain of thought",
      description:
        "Agent steps (Trace lines) inside Reasoning with a custom “Working” label; finished blocks stay open.",
      render: ChainOfThoughtStory,
    },
  ],
};

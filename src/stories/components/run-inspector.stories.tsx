import { RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  type RunData,
  RunInspector,
  RunInspectorContent,
  RunInspectorSteps,
  RunInspectorTrigger,
  type RunStep,
} from "@/components/ui/run-inspector";

const RUN: RunData = {
  model: "Claude Sonnet 4.5",
  durationMs: 9_840,
  totalTokens: 24_388,
  cost: 0.0318,
  steps: [
    {
      type: "model",
      id: "m1",
      model: "Claude Sonnet 4.5",
      status: "retried",
      attempt: 1,
      offsetMs: 0,
      durationMs: 1_120,
      finishReason: "error",
      error: "529 overloaded_error: Overloaded",
      requestId: "req_011CRv3xG9Qwz7Jk",
    },
    {
      type: "model",
      id: "m2",
      model: "Claude Sonnet 4.5",
      status: "success",
      attempt: 2,
      offsetMs: 1_400,
      durationMs: 2_310,
      timeToFirstTokenMs: 640,
      inputTokens: 1_204,
      cacheReadTokens: 18_432,
      cacheWriteTokens: 0,
      outputTokens: 188,
      reasoningTokens: 96,
      cost: 0.0094,
      finishReason: "tool-calls",
      requestId: "req_011CRv3yH2Kd81Ls",
    },
    {
      type: "tool",
      id: "t1",
      name: "searchOrders",
      status: "success",
      offsetMs: 3_720,
      durationMs: 412,
      input: { customerId: "cus_R2x9", since: "2026-11-01" },
      output: {
        orders: [
          { id: "ord_8812", total: 129.0, status: "refunded" },
          { id: "ord_8790", total: 54.5, status: "delivered" },
        ],
      },
    },
    {
      type: "tool",
      id: "t2",
      name: "getRefundStatus",
      status: "error",
      offsetMs: 3_730,
      durationMs: 2_000,
      input: { orderId: "ord_8812" },
      error: "Timed out after 2s (payments API)",
    },
    {
      type: "model",
      id: "m3",
      model: "Claude Sonnet 4.5",
      status: "success",
      offsetMs: 5_800,
      durationMs: 4_040,
      timeToFirstTokenMs: 820,
      inputTokens: 1_812,
      cacheReadTokens: 2_104,
      cacheWriteTokens: 0,
      outputTokens: 648,
      reasoningTokens: 0,
      cost: 0.0224,
      finishReason: "stop",
      requestId: "req_011CRv41aPq0Zx3",
    },
  ],
};

function Turn({ run, text }: { run: RunData; text: string }) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <Message>
        <MessageAvatar>AI</MessageAvatar>
        <MessageContent>
          <p>{text}</p>
          <MessageFooter>
            <ChatMessageActions>
              <ChatMessageCopyAction value={text} />
              <ChatMessageAction aria-label="Regenerate">
                <RefreshCwIcon />
              </ChatMessageAction>
              <RunInspector>
                <RunInspectorTrigger />
                <RunInspectorContent>
                  <RunInspectorSteps run={run} />
                </RunInspectorContent>
              </RunInspector>
            </ChatMessageActions>
          </MessageFooter>
        </MessageContent>
      </Message>
    </div>
  );
}

function UsageStory() {
  return (
    <Turn
      run={RUN}
      text="Your refund for order ord_8812 was issued on 12 December. I couldn't reach the payments API to confirm it has settled."
    />
  );
}

// A stopped turn: the call the stop cut off knew only its input, and an
// earlier execution lost to a crash knew nothing.
const INTERRUPTED: RunData = {
  model: "Claude Sonnet 4.5",
  durationMs: 61_200,
  totalTokens: 19_870,
  cost: 0.0211,
  interruptedCalls: 2,
  steps: [
    {
      type: "model",
      id: "i1",
      model: "Claude Sonnet 4.5",
      status: "interrupted",
      usage: "unknown",
      attempt: 1,
      offsetMs: 0,
      durationMs: 4_300,
    },
    {
      type: "model",
      id: "i2",
      model: "Claude Sonnet 4.5",
      status: "interrupted",
      usage: "partial",
      attempt: 2,
      offsetMs: 52_100,
      durationMs: 9_100,
      timeToFirstTokenMs: 820,
      inputTokens: 1_310,
      cacheReadTokens: 18_560,
      cacheWriteTokens: 0,
      outputTokens: 0,
      cost: 0.0211,
    },
  ],
};

function InterruptedStory() {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-3xl bg-overlay p-6 text-overlay-foreground shadow-overlay">
      <RunInspectorSteps run={INTERRUPTED} />
    </div>
  );
}

// The timeline without the sheet, at the sheet's width.
function InlineStory() {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-3xl bg-overlay p-6 text-overlay-foreground shadow-overlay">
      <RunInspectorSteps run={RUN} />
    </div>
  );
}

// Steps arrive while the turn runs.
function StreamingStory() {
  const [count, setCount] = useState(1);
  const [run, setRun] = useState(0);
  const done = count > RUN.steps.length;

  useEffect(() => {
    if (done) {
      return;
    }
    const timer = setTimeout(() => setCount(count + 1), 1100);
    return () => clearTimeout(timer);
  }, [count, done]);

  const steps = RUN.steps
    .slice(0, count)
    .map((step, index) =>
      index === count - 1 && !done
        ? { ...step, status: "running" as const, durationMs: undefined }
        : step,
    );

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-3">
      <div
        key={run}
        className="flex flex-col gap-5 rounded-3xl bg-overlay p-6 text-overlay-foreground shadow-overlay"
      >
        <RunInspectorSteps
          run={{
            ...RUN,
            steps,
            durationMs: done ? RUN.durationMs : undefined,
            totalTokens: done ? RUN.totalTokens : undefined,
            cost: done ? RUN.cost : undefined,
          }}
        />
      </div>
      <Button
        variant="tertiary"
        size="xs"
        className="self-end"
        onClick={() => {
          setCount(1);
          setRun(run + 1);
        }}
      >
        Replay
      </Button>
    </div>
  );
}

// 40 steps, one with a ~200 KB output and one with a 60 KB minified line.
const ROWS = Array.from({ length: 2_400 }, (_, index) => ({
  id: `row_${String(index).padStart(5, "0")}`,
  email: `customer.${index}@northwind-industries-holdings.example.com`,
  plan: index % 3 === 0 ? "enterprise" : "pro",
  mrr: (index * 37) % 900,
}));

const SPECIAL_TOOLS: Record<number, { name: string; output: unknown }> = {
  1: {
    name: "exportAllCustomersWithSubscriptionHistoryToWarehouse",
    output: { rows: ROWS },
  },
  3: {
    name: "fetchMinifiedPayload",
    output: JSON.stringify(ROWS.slice(0, 600)),
  },
};

function modelStep(index: number, offset: number, duration: number): RunStep {
  return {
    type: "model",
    id: `m${index}`,
    model: index === 0 ? "claude-opus-4-5" : "claude-sonnet-4-5-20250929",
    status: "success",
    offsetMs: offset,
    durationMs: duration,
    timeToFirstTokenMs: 300 + index * 11,
    inputTokens: 1_000 + index * 4_321,
    cacheReadTokens: index * 12_000,
    cacheWriteTokens: index === 0 ? 48_211 : 0,
    outputTokens: 120 + index * 13,
    reasoningTokens: index % 4 === 0 ? 512 : undefined,
    cost: index === 20 ? null : 0.002 + index * 0.0011,
    finishReason: index === 38 ? "stop" : "tool-calls",
  };
}

function toolStep(index: number, offset: number, duration: number): RunStep {
  const special = SPECIAL_TOOLS[index];
  const failed = index === 7;
  return {
    type: "tool",
    id: `t${index}`,
    name: special?.name ?? "queryDatabase",
    status: failed ? "error" : "success",
    offsetMs: offset,
    durationMs: duration,
    input: { sql: `select * from customers limit ${index * 100}` },
    output: special ? special.output : { count: index },
    error: failed ? 'relation "customer_v2" does not exist' : undefined,
  };
}

function bigRun(): RunData {
  const steps: RunStep[] = [];
  let offset = 0;
  for (let index = 0; index < 40; index++) {
    const isModel = index % 2 === 0;
    const duration = isModel
      ? 900 + ((index * 431) % 4000)
      : 80 + ((index * 97) % 1500);
    steps.push(
      isModel
        ? modelStep(index, offset, duration)
        : toolStep(index, offset, duration),
    );
    offset += duration + 40;
  }
  return {
    model: "claude-sonnet-4-5-20250929",
    requestedModel: "claude-opus-4-5",
    durationMs: offset,
    totalTokens: 12_843_910,
    cost: 18.42,
    steps,
  };
}

function WorstCaseStory() {
  const [run] = useState(bigRun);
  return (
    <div className="flex w-full flex-col gap-6">
      <Turn
        run={run}
        text="40 steps, a 200 KB tool output, a 60 KB single-line output, an unknown price on one call, and a fallback model. Open the inspector."
      />
      <div className="mx-auto flex w-full max-w-xs flex-col gap-5 rounded-3xl bg-overlay p-4 text-overlay-foreground shadow-overlay">
        <RunInspectorSteps
          run={{
            model: "通义千问-Max",
            durationMs: 0,
            totalTokens: 0,
            cost: 0,
            steps: [
              {
                type: "tool",
                id: "x",
                name: "a",
                status: "success",
                durationMs: 0,
              },
            ],
          }}
        />
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The trace of one assistant turn: totals, then every model call and tool call in order. A side sheet on desktop and a bottom drawer on phones. Rows expand into the token breakdown or the tool's input and output; big payloads are cut with “Show more”.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "The footer action opens the inspector.",
      render: UsageStory,
    },
    {
      name: "Inline",
      description:
        "The same content without the sheet: a retried call, tool calls (one failed), and the final call.",
      render: InlineStory,
    },
    {
      name: "Interrupted calls",
      description:
        "Calls cut off before Claude reported usage (a crash, then the stop button): billed, with the output unknown. A call cut off after its response started still knows its input.",
      render: InterruptedStory,
    },
    {
      name: "Streaming",
      description:
        "Steps arrive while the turn runs; totals fill in at the end.",
      render: StreamingStory,
    },
    {
      name: "Worst case",
      description:
        "40 steps with huge payloads in the sheet, and an all-zero run with one-letter names at 320px.",
      render: WorstCaseStory,
    },
  ],
};

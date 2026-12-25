import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  type ChatRunDetails,
  type RunData,
  RunInspector,
  type RunStep,
  type RunToolPayload,
  type RunTurn,
} from "@/components/ui/run-inspector";
import { RunInspectorChat } from "@/components/ui/run-inspector-panel";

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

const EVERYTHING: RunStep[] = [
  {
    type: "model",
    id: "e0",
    model: "soniox/stt-async-v5",
    purpose: "transcription",
    status: "success",
    durationMs: 21_300,
    cost: 0.0042,
  },
  { type: "event", id: "e1", event: "memory", status: "success" },
  {
    type: "tool",
    id: "e2",
    name: "callServerTool",
    target: "Linear · create_issue",
    status: "success",
    approved: true,
    offsetMs: 400,
    durationMs: 1_300,
    input: {
      server: "Linear",
      tool: "create_issue",
      arguments: { title: "Fix the login page" },
    },
    output: { outcome: "done", text: "Created ENG-412" },
  },
  {
    type: "tool",
    id: "e3",
    name: "COMPOSIO_MULTI_EXECUTE_TOOL",
    target: "GMAIL_SEND_EMAIL, SLACK_SEND_MESSAGE",
    status: "skipped",
    note: "Denied by the user.",
    offsetMs: 1_800,
  },
  {
    type: "tool",
    id: "e4",
    name: "readServerResource",
    target: "Linear · file:///runbook.md",
    status: "error",
    error: "The server reported a failure.",
    offsetMs: 1_900,
    durationMs: 220,
  },
  {
    type: "event",
    id: "e5",
    event: "requests",
    status: "success",
    name: "Composio $0.002 apps",
    unit: "call",
    units: 3,
    cost: 0.006,
    offsetMs: 2_300,
  },
  {
    type: "tool",
    id: "e6",
    name: "askUser",
    status: "waiting",
    note: "Waiting for the user's answers.",
    offsetMs: 2_600,
  },
  {
    type: "model",
    id: "e7",
    model: "claude-opus-5-6",
    status: "error",
    offsetMs: 2_700,
    error: "Claude is overloaded right now. Try again in a moment.",
    errorDetail: "HTTP 529 overloaded_error",
  },
];

function turn(id: string, run: RunData, patch: Partial<RunTurn> = {}): RunTurn {
  return {
    ...run,
    id,
    prompt: "Where is my refund for order ord_8812?",
    startedAt: "2026-12-14T09:20:00.000Z",
    trigger: "submit",
    effort: "medium",
    bypass: false,
    ...patch,
  };
}

const CHAT: ChatRunDetails = {
  turns: [
    turn("t1", RUN),
    turn("t2", INTERRUPTED, { trigger: "regenerate" }),
    turn(
      "t3",
      {
        durationMs: 3_000,
        totalTokens: 1_840,
        cost: 0.0102,
        unpricedCalls: 1,
        requestedModel: "claude-opus-5-6",
        steps: EVERYTHING,
      },
      { prompt: "File it in Linear and tell the team", bypass: true },
    ),
  ],
};

/** The chat as the route sends it: payloads apart, fetched per call. */
function fakeFetcher(details: ChatRunDetails) {
  const payloads = new Map<string, RunToolPayload>();
  const light = {
    turns: details.turns.map((entry) => ({
      ...entry,
      steps: entry.steps.map((step) => {
        if (step.type !== "tool") {
          return step;
        }
        const { input, output, ...rest } = step;
        payloads.set(step.id, { input, output });
        return { ...rest, payload: "lazy" as const };
      }),
    })),
  };
  return async (url: string) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const call = /\/tools\/(.+)$/.exec(url)?.[1];
    return Response.json(call ? (payloads.get(call) ?? {}) : light);
  };
}

function SheetStory({
  details,
  title,
}: {
  details: ChatRunDetails | null;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const [fetcher] = useState(() =>
    details
      ? fakeFetcher(details)
      : async () => new Response(null, { status: 500 }),
  );
  return (
    <>
      <Button variant="tertiary" onClick={() => setOpen(true)}>
        Run details
      </Button>
      <RunInspector
        open={open}
        onOpenChange={setOpen}
        url="/runs"
        description={title}
        fetcher={fetcher}
      />
    </>
  );
}

// The content without the sheet, at the sheet's width.
function InlineStory({ details }: { details: ChatRunDetails }) {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-3xl bg-overlay p-6 text-overlay-foreground shadow-overlay">
      <RunInspectorChat details={details} />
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

const LONG =
  "https://northwind-industries-holdings.example.com/very/long/path/that/has/no/spaces/at/all/to/break/on";

function worstCase(): ChatRunDetails {
  return {
    turns: [
      ...Array.from({ length: 60 }, (_, index) =>
        turn(`w${index}`, RUN, {
          prompt: index % 2 ? LONG : "مرحبا، 東京タワー 🗼 কেমন আছেন",
          trigger: index % 3 ? "submit" : "regenerate",
        }),
      ),
      turn(
        "compact",
        { durationMs: 0, totalTokens: 0, cost: null, steps: [] },
        { trigger: "compact", prompt: undefined },
      ),
      turn("big", bigRun(), { prompt: undefined }),
    ],
  };
}

function WorstCaseStory() {
  const [details] = useState(worstCase);
  return <SheetStory details={details} title={`${LONG} ${LONG}`} />;
}

export const stories: StoryFile = {
  description:
    "What happened behind a whole chat, for admins: totals, then a row per turn (every version of an answer is one) with its model calls, tool calls, paid requests and errors in order. A side sheet on desktop and a bottom drawer on phones. Steps expand into the token breakdown or the tool's input and output, fetched when opened; big payloads are cut with “Show more”.",
  layout: "padded",
  stories: [
    {
      name: "Chat",
      description: "Opened as from a chat's menu; payloads load per call.",
      render: () => <SheetStory details={CHAT} title="Refund for an order" />,
    },
    {
      name: "Inline",
      description:
        "Without the sheet. Open: a recording, memories, a server's tool the user approved, one they declined, a failure, connected apps' requests, a question still waiting, and a provider error.",
      render: () => <InlineStory details={CHAT} />,
    },
    {
      name: "Nothing ran",
      render: () => <InlineStory details={{ turns: [] }} />,
    },
    {
      name: "Not loaded",
      render: () => <SheetStory details={null} title="Refund for an order" />,
    },
    {
      name: "Worst case",
      description:
        "62 turns with unbreakable and non-Latin prompts, a summary on demand, and a 40-step turn with a 200 KB output, a 60 KB single line and a fallback model.",
      render: WorstCaseStory,
    },
  ],
};

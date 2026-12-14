import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { ChatListItem } from "@/lib/chat-ui/list-store";
import { creditsToMicros } from "@/lib/credits/math";

/*
 * Fixture data for the chat stories: conversations in the list, and
 * messages in every state the renderer handles. Fixed timestamps (relative
 * to a fixed "now"), so every render is identical.
 */

export const FIXTURE_NOW = Date.UTC(2026, 11, 14, 15, 30);
export const FIXTURE_ZONE = "UTC";

const hoursAgo = (hours: number) =>
  new Date(FIXTURE_NOW - hours * 3_600_000).toISOString();

let counter = 0;
function id(): string {
  counter++;
  return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
}

function chat(
  title: string | null,
  hours: number,
  extra: Partial<ChatListItem> = {},
): ChatListItem {
  return {
    id: id(),
    title,
    modelId: "claude-opus-5-5",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: hoursAgo(hours + 1),
    lastMessageAt: hoursAgo(hours),
    running: false,
    unread: false,
    ...extra,
  };
}

export const LIST_ITEMS: ChatListItem[] = [
  chat("Launch checklist for Friday", 30, { pinned: true }),
  chat("Pricing page copy", 200, { pinned: true }),
  chat(null, 0.1, { running: true }),
  chat("Why is my useEffect running twice?", 1, { unread: true }),
  chat("Lisbon food walk, three days", 3),
  chat("Quarterly report summary", 26),
  chat("Explain vector databases with an example", 50),
  chat("Draft: team announcement about the move", 100),
  chat("Refactor the billing webhook handler", 160),
  chat("SQL: find duplicate customers by email and keep the newest", 300),
  chat("Gift ideas", 600),
  chat("Notes from the design review", 1200),
];

export const WORST_CASE_ITEMS: ChatListItem[] = [
  chat(
    "A remarkably long conversation title that keeps going well past the width of the sidebar so it has to truncate cleanly",
    0.5,
    { unread: true },
  ),
  chat("Supercalifragilisticexpialidocious_unbreakable_identifier_name", 2, {
    running: true,
  }),
  chat("日本語のタイトル：来週の旅行計画について相談", 4),
  chat("🚀🔥 Emoji title 🎉✨", 5, { pinned: true }),
  chat("x", 8),
];

export const ARCHIVED_ITEMS: ChatListItem[] = [
  chat("Old onboarding flow ideas", 900, { archived: true }),
  chat("2025 tax questions", 4000, { archived: true }),
];

// --- Messages ------------------------------------------------------------------

const USAGE = {
  model: "claude-opus-5-5",
  inputTokens: 1_204,
  cacheReadTokens: 18_400,
  cacheWriteTokens: 0,
  outputTokens: 512,
  reasoningTokens: 140,
  totalTokens: 20_116,
  cost: 0.0187,
  currency: "USD" as const,
  costNanoUsd: 18_700_000,
  // $0.0187 at a 75% markup, rounded up: 3.28 credits.
  creditMicros: 3_272_500,
  contextTokens: 20_116,
  durationMs: 6_400,
  timeToFirstTokenMs: 820,
  modelCalls: 1,
  toolCalls: 0,
};

function user(text: string, extra: ChatUIMessage["parts"] = []): ChatUIMessage {
  return { id: id(), role: "user", parts: [...extra, { type: "text", text }] };
}

function assistant(
  parts: ChatUIMessage["parts"],
  metadata: ChatUIMessage["metadata"] = {
    status: "completed",
    runId: "run-1",
    usage: USAGE,
  },
): ChatUIMessage {
  return { id: id(), role: "assistant", parts, metadata };
}

const MARKDOWN_ANSWER = `Here is the short version.

## What changed

- **Revenue** grew 18% quarter on quarter.
- Enterprise drove most of it (+25%).
- Pro churn rose from 2.1% to 2.9%.

| Plan | Q2 | Q3 | Change | Notes |
| --- | --- | --- | --- | --- |
| Pro | $412K | $441K | +7% | Churn up after the August price change |
| Enterprise | $608K | $763K | +25% | Three new logos |
| Team | $120K | $131K | +9% | Steady |

\`\`\`ts
export function growth(previous: number, current: number) {
  return (current - previous) / previous;
}
\`\`\`

> Churn is the one number to watch next quarter.`;

export const SHORT_THREAD: ChatUIMessage[] = [
  user("What changed in Q3? Keep it short."),
  assistant([
    { type: "step-start" },
    {
      type: "reasoning",
      text: "The user wants the headline numbers. I'll pull revenue by plan and flag churn.",
      state: "done",
    },
    { type: "text", text: MARKDOWN_ANSWER, state: "done" },
  ]),
];

export function longThread(turns: number): ChatUIMessage[] {
  const messages: ChatUIMessage[] = [];
  for (let index = 0; index < turns; index++) {
    messages.push(
      user(`Question ${index + 1}: how does step ${index + 1} work?`),
    );
    messages.push(
      assistant([
        {
          type: "text",
          text: `Step ${index + 1} takes the output of the previous step and **refines** it.\n\n1. Read the input.\n2. Apply the rule.\n3. Hand it on.`,
          state: "done",
        },
      ]),
    );
  }
  return messages;
}

const IMAGE = (label: string, hue: number) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="hsl(${hue} 70% 60%)"/><text x="320" y="225" font-family="sans-serif" font-size="40" fill="white" text-anchor="middle">${label}</text></svg>`,
  )}`;

export const ATTACHMENT_THREAD: ChatUIMessage[] = [
  user("What do these two show, and does the PDF agree?", [
    {
      type: "file",
      mediaType: "image/png",
      url: IMAGE("Chart A", 210),
      filename: "chart-a.png",
    },
    {
      type: "file",
      mediaType: "image/png",
      url: IMAGE("Chart B", 150),
      filename: "chart-b.png",
    },
    {
      type: "file",
      mediaType: "application/pdf",
      url: "/api/attachments/00000000-0000-4000-8000-0000000000aa",
      filename: "Q3 board report.pdf",
    },
  ]),
  assistant([
    {
      type: "text",
      text: "Chart A shows revenue by plan; chart B shows churn. The PDF's numbers match both.",
      state: "done",
    },
  ]),
];

export const TOOL_THREAD: ChatUIMessage[] = [
  user("What time is it in Tokyo?"),
  assistant([
    { type: "step-start" },
    {
      type: "tool-getCurrentTime",
      toolCallId: "call-1",
      state: "output-available",
      input: { timeZone: "Asia/Tokyo" },
      output: {
        timeZone: "Asia/Tokyo",
        iso: "2026-12-14T15:30:00.000Z",
        local: "Tuesday, 15 December 2026, 00:30",
        utcOffset: "GMT+09:00",
      },
    },
    { type: "step-start" },
    {
      type: "text",
      text: "It's **00:30** on Tuesday in Tokyo.",
      state: "done",
    },
  ]),
];

export const APPROVAL_THREAD: ChatUIMessage[] = [
  user("Send me a note to buy milk on the way home."),
  assistant(
    [
      { type: "step-start" },
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "call-2",
        state: "approval-requested",
        input: {
          subject: "Buy milk",
          body: "On the way home, pick up milk (oat, 1 L).",
        },
        approval: { id: "approval-1" },
      },
    ],
    { status: "awaiting-approval", runId: "run-2" },
  ),
];

export const DECLINED_THREAD: ChatUIMessage[] = [
  user("Send me a note to buy milk."),
  assistant([
    { type: "step-start" },
    {
      type: "tool-sendNoteToSelf",
      toolCallId: "call-3",
      state: "output-denied",
      input: { subject: "Buy milk", body: "Pick up milk." },
      approval: { id: "approval-2", approved: false },
    },
    { type: "step-start" },
    { type: "text", text: "Okay, I won't send it.", state: "done" },
  ]),
];

export function errorThread(
  kind: NonNullable<ChatUIMessage["metadata"]>["error"] extends infer E
    ? E extends { kind: infer K }
      ? K
      : never
    : never,
  message: string,
  retryAfter?: number,
): ChatUIMessage[] {
  return [
    user("Tell me about the history of typography."),
    assistant([], {
      status: kind === "refused" ? "refused" : "failed",
      runId: "run-3",
      error: { kind, message, ...(retryAfter ? { retryAfter } : {}) },
    }),
  ];
}

export const STOPPED_THREAD: ChatUIMessage[] = [
  user("Write a long essay about rivers."),
  assistant(
    [
      {
        type: "text",
        text: "Rivers shape the land they cross. Over thousands of years a river",
        state: "done",
      },
    ],
    { status: "stopped", runId: "run-4", usage: USAGE },
  ),
];

export const FALLBACK_THREAD: ChatUIMessage[] = [
  user("Summarise this in one line."),
  assistant(
    [{ type: "text", text: "Revenue up 18%, churn up too.", state: "done" }],
    {
      status: "completed",
      runId: "run-5",
      usage: {
        ...USAGE,
        model: "claude-sonnet-5-5",
        requestedModel: "claude-opus-5-5",
      },
    },
  ),
];

export const STREAMING_THREAD: ChatUIMessage[] = [
  user("Explain how vector databases work."),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "Start with embeddings, then nearest-neighbour search.",
        state: "done",
      },
      {
        type: "text",
        text: "A vector database stores **embeddings**: lists of numbers that place similar things near each other. To answer a query it",
        state: "streaming",
      },
    ],
    { runId: "run-6", status: "streaming" },
  ),
];

export const THINKING_THREAD: ChatUIMessage[] = [
  user("Plan a three-day trip to Lisbon."),
  assistant([], { runId: "run-7", status: "streaming" }),
];

/** The sidebar credit meter's balance in the app frame: a typical month. */
export const CREDIT_BALANCE = {
  grantedMicros: creditsToMicros(500),
  usedMicros: creditsToMicros(320),
  remainingMicros: creditsToMicros(180),
};

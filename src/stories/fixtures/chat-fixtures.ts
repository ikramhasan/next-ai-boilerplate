import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { AskUserInput, AskUserOutput } from "@/lib/ai/tools/schemas";
import type { ChatListItem } from "@/lib/chat-ui/chat-list";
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
    modelId: "claude-opus-5-6",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: hoursAgo(hours + 1),
    lastMessageAt: hoursAgo(hours),
    running: false,
    unread: false,
    sharing: null,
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
  model: "claude-opus-5-6",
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
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        // Claude ends reasoning blocks with blank lines; the UI trims them.
        text: "I don't know the current time, so I should check it for Tokyo.\n\n",
        state: "done",
      },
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
        type: "reasoning",
        text: "It is just after midnight there, early Tuesday.",
        state: "done",
      },
      {
        type: "text",
        text: "It's **00:30** on Tuesday in Tokyo.",
        state: "done",
      },
    ],
    {
      status: "completed",
      runId: "run-1",
      usage: USAGE,
      reasoningMs: [1400, 600],
    },
  ),
];

const SEARCH_RESULTS = [
  {
    title: "Durable execution, explained",
    url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
    site: "Workflow DevKit",
    snippet:
      "A durable workflow records the result of every step, so after a crash it replays from its history instead of starting over.",
    date: "2026-11-02",
  },
  {
    title: "Postgres as a job queue: what to watch for",
    url: "https://www.postgresql.org/docs/current/sql-select.html",
    site: "PostgreSQL Docs",
    snippet:
      "SKIP LOCKED makes Postgres a dependable queue for moderate volumes. Watch table bloat and keep transactions short.",
  },
  {
    title: "Streaming responses that survive a reload",
    url: "https://developer.mozilla.org/en-US/docs/Web/API/Streams_API",
    site: "developer.mozilla.org",
    snippet:
      "Write every chunk to storage before it reaches the client, and let a reconnecting client replay the log.",
  },
  {
    title: "Idempotency keys in practice",
    url: "https://stripe.com/blog/idempotency",
    site: "Stripe",
    snippet:
      "Claim the key before doing the side effect, and record the result under the same key.",
  },
];

/** A researched answer: two searches, a page read, inline citations. */
export const SEARCH_THREAD: ChatUIMessage[] = [
  user("How do durable workflows survive a server crash?"),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "I should check current sources rather than rely on memory.",
        state: "done",
      },
      {
        type: "tool-searchWeb",
        toolCallId: "call-s1",
        state: "output-available",
        input: { query: "durable workflow crash recovery" },
        output: {
          query: "durable workflow crash recovery",
          results: SEARCH_RESULTS,
        },
      },
      {
        type: "tool-searchWeb",
        toolCallId: "call-s2",
        state: "output-available",
        input: { query: "postgres job queue skip locked" },
        output: { query: "postgres job queue skip locked", results: [] },
      },
      { type: "step-start" },
      {
        type: "tool-readWebPage",
        toolCallId: "call-r1",
        state: "output-available",
        input: {
          url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
        },
        output: {
          url: "https://useworkflow.dev/docs/foundations/workflows-and-steps",
          title: "Durable execution, explained",
          site: "useworkflow.dev",
          description:
            "How workflows record each step and replay after a crash.",
          text: "# Durable execution, explained\n\n…",
          truncated: false,
        },
      },
      { type: "step-start" },
      {
        type: "reasoning",
        text: "The docs explain the replay; the blog covers the queue.",
        state: "done",
      },
      {
        type: "text",
        text: "A durable workflow stores the result of every step before it starts the next one. When the server dies, another process picks the run up and **replays its history**: finished steps return their stored results, and only the interrupted step runs again [Workflow DevKit](https://useworkflow.dev/docs/foundations/workflows-and-steps).\n\nThe queue underneath can be Postgres itself, using `SKIP LOCKED` so two workers never take the same job [PostgreSQL Docs](https://www.postgresql.org/docs/current/sql-select.html). Steps with side effects must be idempotent, since a step can run twice.",
        state: "done",
      },
    ],
    {
      status: "completed",
      runId: "run-s",
      usage: USAGE,
      reasoningMs: [900, 500],
    },
  ),
];

/** Mid-answer: a search running in the thinking block. */
export const SEARCHING_THREAD: ChatUIMessage[] = [
  user("How do durable workflows survive a server crash?"),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "I should check current sources rather than rely on memory.",
        state: "done",
      },
      {
        type: "tool-searchWeb",
        toolCallId: "call-sw",
        state: "input-available",
        input: { query: "durable workflow crash recovery" },
      },
    ],
    { status: "streaming", runId: "run-sw" },
  ),
];

const LONG_TITLE =
  "An extraordinarily long article title that keeps going well past any reasonable length to see whether the preview card clamps it to two lines as it should";

/** Worst case: many sources, long and unbreakable names, every script. */
export const WORST_CASE_SEARCH_THREAD: ChatUIMessage[] = [
  user("Find me everything about it"),
  assistant(
    [
      { type: "step-start" },
      {
        type: "tool-searchWeb",
        toolCallId: "call-wc1",
        state: "output-available",
        input: {
          query:
            "a very long search query with many words that will not fit on one line of the thinking block at all",
        },
        output: {
          query: "long",
          results: [
            {
              title: LONG_TITLE,
              url: "https://a-very-long-subdomain-name-for-testing.example.com/path/that/goes/on/and/on/without/any/breaks/whatsoever",
              site: "Supercalifragilisticexpialidocious Engineering Weblog International",
              snippet: "x".repeat(400),
            },
            {
              title: "日本語のタイトル：耐久性のあるワークフロー",
              url: "https://jp.example.com/記事",
              site: "日本経済新聞",
              snippet: "クラッシュ後も処理を続けます。",
            },
            {
              title: "عنوان باللغة العربية",
              url: "https://ar.example.com/مقال",
              site: "مثال",
              snippet: "نص تجريبي من اليمين إلى اليسار.",
            },
            {
              title: "Заголовок на русском",
              url: "https://ru.example.com/statya",
              site: "Пример",
              snippet: "Пример текста.",
            },
            {
              title: "🚀 Emoji title 🎉",
              url: "https://emoji.example.com/",
              site: "🚀",
              snippet: "",
            },
            {
              title: "X",
              url: "https://x.example.com/x",
              site: "X",
              snippet: "X",
            },
            ...Array.from({ length: 8 }, (_, index) => ({
              title: `Result ${index + 7}`,
              url: `https://site${index + 7}.example.org/page`,
              site: `site${index + 7}.example.org`,
              snippet: "Another result.",
            })),
          ],
        },
      },
      {
        type: "tool-readWebPage",
        toolCallId: "call-wc2",
        state: "output-error",
        input: { url: "https://blocked.example.com/paywalled" },
        errorText: "The page could not be read.",
      },
      {
        type: "text",
        text: `Here is the long one [${LONG_TITLE}](https://a-very-long-subdomain-name-for-testing.example.com/path/that/goes/on/and/on/without/any/breaks/whatsoever), the Japanese one [日本経済新聞](https://jp.example.com/記事), and a link that is not a source [elsewhere](https://elsewhere.example.com/).`,
        state: "done",
      },
    ],
    { status: "completed", runId: "run-wc", usage: USAGE },
  ),
];

/** Mid-answer: thinking done, a background tool still running. */
export const WORKING_THREAD: ChatUIMessage[] = [
  user("What time is it in Tokyo?"),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "I don't know the current time, so I should check it for Tokyo.",
        state: "done",
      },
      {
        type: "tool-getCurrentTime",
        toolCallId: "call-w",
        state: "input-available",
        input: { timeZone: "Asia/Tokyo" },
      },
    ],
    { status: "streaming", runId: "run-w" },
  ),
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

const LAUNCH_QUESTIONS: AskUserInput = {
  questions: [
    {
      id: "audience",
      question: "Who is the launch post for?",
      description: "I'll pitch the wording at them.",
      type: "single",
      options: [
        {
          id: "developers",
          label: "Developers",
          description: "Code samples, no fluff",
        },
        { id: "designers", label: "Designers" },
        { id: "everyone", label: "Everyone" },
      ],
      allowOther: true,
    },
    {
      id: "channels",
      question: "Where will it be posted?",
      type: "multiple",
      options: [
        { id: "blog", label: "Blog" },
        { id: "x", label: "X" },
        { id: "linkedin", label: "LinkedIn" },
      ],
    },
    { id: "date", question: "When does it go out?", type: "text" },
  ],
};

function question(
  input: AskUserInput,
  state: "input-available" | "output-available",
  output?: AskUserOutput,
): ChatUIMessage["parts"][number] {
  return (
    state === "output-available"
      ? { type: "tool-askUser", toolCallId: "call-q", state, input, output }
      : { type: "tool-askUser", toolCallId: "call-q", state, input }
  ) as ChatUIMessage["parts"][number];
}

export const QUESTION_THREAD: ChatUIMessage[] = [
  user("Write the launch post for our new release."),
  assistant(
    [
      { type: "step-start" },
      { type: "text", text: "A few quick questions first.", state: "done" },
      question(LAUNCH_QUESTIONS, "input-available"),
    ],
    { status: "awaiting-input", runId: "run-q" },
  ),
];

export const ANSWERED_QUESTION_THREAD: ChatUIMessage[] = [
  user("Write the launch post for our new release."),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "The audience and channels change the tone and length, so I should ask before writing.",
        state: "done",
      },
      { type: "text", text: "A few quick questions first.", state: "done" },
      question(LAUNCH_QUESTIONS, "output-available", {
        status: "answered",
        answers: [
          {
            id: "audience",
            question: "Who is the launch post for?",
            status: "answered",
            selected: [{ id: "developers", label: "Developers" }],
          },
          {
            id: "channels",
            question: "Where will it be posted?",
            status: "answered",
            selected: [
              { id: "blog", label: "Blog" },
              { id: "linkedin", label: "LinkedIn" },
            ],
          },
          { id: "date", question: "When does it go out?", status: "skipped" },
        ],
      }),
      { type: "step-start" },
      {
        type: "reasoning",
        text: "Developers on the blog and LinkedIn: lead with what changed, keep it short, add a code sample.",
        state: "done",
      },
      {
        type: "text",
        text: "Got it: a developer-focused post for the blog and LinkedIn.",
        state: "done",
      },
    ],
    {
      status: "completed",
      runId: "run-q",
      usage: USAGE,
      reasoningMs: [800, 4200],
    },
  ),
];

export const UNANSWERED_QUESTION_THREAD: ChatUIMessage[] = [
  user("Write the launch post for our new release."),
  assistant([
    { type: "step-start" },
    { type: "text", text: "A few quick questions first.", state: "done" },
    question(LAUNCH_QUESTIONS, "input-available"),
  ]),
  user("Never mind, just give me three headline ideas."),
  assistant([
    { type: "step-start" },
    { type: "text", text: "Here are three headlines.", state: "done" },
  ]),
];

/** Every limit at once: four questions, six long options, mixed scripts. */
export const WORST_CASE_QUESTION_THREAD: ChatUIMessage[] = [
  user("Plan the rollout."),
  assistant(
    [
      { type: "step-start" },
      question(
        {
          questions: [
            {
              id: "region",
              question:
                "Which regions should the first wave of the rollout reach, considering the support hours we can staff and the legal review that is still open for two of them?",
              description:
                "Pick every region where the team can answer tickets within a business day. Regions without a signed data-processing agreement have to wait for the second wave regardless of demand.",
              type: "multiple",
              options: [
                {
                  id: "eu",
                  label:
                    "European Union (all member states, including the ones with additional local requirements)",
                  description:
                    "Needs the updated DPA; Ireland and Germany already signed",
                },
                { id: "uk", label: "United Kingdom" },
                { id: "jp", label: "日本 (Japan) — 東京と大阪のサポート" },
                { id: "ar", label: "الشرق الأوسط وشمال أفريقيا" },
                {
                  id: "long",
                  label:
                    "https://status.example.com/regions/asia-pacific/singapore-and-sydney-datacenters",
                },
                { id: "emoji", label: "🌎 Everywhere else 🚀🚀🚀" },
              ],
              allowOther: true,
            },
            {
              id: "a",
              question: "Ready?",
              type: "single",
              options: [
                { id: "y", label: "Y" },
                { id: "n", label: "N" },
              ],
            },
            { id: "b", question: "Notes", type: "text" },
            {
              id: "c",
              question: "Риск-ревью уже проведено?",
              type: "single",
              options: [
                { id: "da", label: "Да" },
                { id: "net", label: "Нет" },
              ],
            },
          ],
        },
        "input-available",
      ),
    ],
    { status: "awaiting-input", runId: "run-w" },
  ),
];

export const PERMISSION_THREAD: ChatUIMessage[] = [
  user("Rewrite my draft so it reads better."),
  assistant(
    [
      { type: "step-start" },
      {
        type: "text",
        text: "Before I start, I need your go-ahead.",
        state: "done",
      },
      {
        type: "tool-requestApproval",
        toolCallId: "call-p",
        state: "approval-requested",
        input: {
          action: "Rewrite all 12 sections of your draft",
          details:
            "Every section is replaced with a new version. Your current text stays in this chat, but the new draft will not keep its wording.",
        },
        approval: { id: "approval-p" },
      },
    ],
    { status: "awaiting-approval", runId: "run-p" },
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

/** The step limit, or a timeout after some work: no closing answer. */
export const PAUSED_THREAD: ChatUIMessage[] = [
  user("What time is it for each of our offices?"),
  assistant(
    Array.from({ length: 12 }, (_, index) => ({
      type: "tool-getCurrentTime" as const,
      toolCallId: `paused-${index}`,
      state: "output-available" as const,
      input: {},
      output: {
        timeZone: "Asia/Tokyo",
        iso: "2026-12-14T15:30:00.000Z",
        local: "Tuesday, 15 December 2026, 00:30",
        utcOffset: "GMT+09:00",
      },
    })),
    {
      status: "completed",
      finishReason: "tool-calls",
      runId: "run-6",
      usage: USAGE,
    },
  ),
];

/** Cut off at `max_tokens`. */
export const LENGTH_THREAD: ChatUIMessage[] = [
  user("Write a long essay about rivers."),
  assistant(
    [
      {
        type: "text",
        text: "Rivers shape the land they cross. Over thousands of years a river",
        state: "done",
      },
    ],
    {
      status: "completed",
      finishReason: "length",
      runId: "run-7",
      usage: USAGE,
    },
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
        model: "claude-sonnet-5-6",
        requestedModel: "claude-opus-5-6",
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

/** A long chat whose next turn summarizes the earlier messages first. */
export const COMPACTING_THREAD: ChatUIMessage[] = [
  user("Now draft the itinerary for day three."),
  assistant([], { runId: "run-8", status: "streaming", compaction: "running" }),
];

/** An answer that started from a summary of the messages before it. */
export const COMPACTED_THREAD: ChatUIMessage[] = [
  user("Now draft the itinerary for day three."),
  assistant(
    [
      {
        type: "text",
        text: "Day three: Sintra. Leave early for Pena Palace, then walk down to Quinta da Regaleira and take the train back for dinner in Alfama.",
        state: "done",
      },
    ],
    { status: "completed", runId: "run-8", usage: USAGE, compaction: "done" },
  ),
];

/** The sidebar credit meter's balance in the app frame: a typical month. */
export const CREDIT_BALANCE = {
  grantedMicros: creditsToMicros(500),
  usedMicros: creditsToMicros(320),
  remainingMicros: creditsToMicros(180),
};

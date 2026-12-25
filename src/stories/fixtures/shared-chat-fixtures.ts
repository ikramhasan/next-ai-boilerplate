import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { sharedAttachmentFromUrl } from "@/lib/attachments/url";
import { sharedMessage } from "@/lib/sharing/shared-message";
import type { SharedChat, SharedChatMessage } from "@/lib/sharing/types";
import {
  ANSWERED_QUESTION_THREAD,
  APPROVAL_THREAD,
  DECLINED_THREAD,
  longThread,
  PERMISSION_THREAD,
  QUESTION_THREAD,
  SEARCH_THREAD,
  SHORT_THREAD,
  TOOL_THREAD,
} from "@/stories/fixtures/chat-fixtures";

/*
 * Shared chats for the stories: owner-side messages passed through the
 * real sanitiser (`sharedMessage`), exactly what a viewer's browser
 * receives. Images get the share's URL there; the storyboard swaps those
 * for inline pictures (the share's route is not reachable from a story).
 */

const STORY_SHARE_ID = "5a7e0c1d-2b3f-4c5d-8e6f-7a8b9c0d1e2f";
const STORY_CHAT_ID = "0193f2a4-7b1c-7d2e-9f3a-4b5c6d7e8f90";
const SNAPSHOT_AT = "2026-12-15T09:12:00.000Z";

let counter = 0;
function id(): string {
  counter++;
  return `00000000-0000-4000-9000-${String(counter).padStart(12, "0")}`;
}

function user(text: string, extra: ChatUIMessage["parts"] = []): ChatUIMessage {
  return { id: id(), role: "user", parts: [...extra, { type: "text", text }] };
}

function assistant(
  parts: ChatUIMessage["parts"],
  metadata: ChatUIMessage["metadata"] = { status: "completed" },
): ChatUIMessage {
  return { id: id(), role: "assistant", parts, metadata };
}

const IMAGE = (label: string, hue: number, width = 640, height = 420) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="hsl(${hue} 60% 58%)"/><text x="${width / 2}" y="${height / 2 + 14}" font-family="sans-serif" font-size="40" fill="white" text-anchor="middle">${label}</text></svg>`,
  )}`;

/** Attachment ids of the fixtures' images, with the picture each shows. */
const PICTURES = new Map<string, string>([
  ["0193f2a4-0000-7000-8000-00000000000a", IMAGE("Floor plan", 210)],
  ["0193f2a4-0000-7000-8000-00000000000b", IMAGE("Kitchen", 30)],
  ["0193f2a4-0000-7000-8000-00000000000c", IMAGE("Garden", 140)],
  ["0193f2a4-0000-7000-8000-00000000000d", IMAGE("Roof", 280, 420, 640)],
]);
const [PLAN, KITCHEN, GARDEN, ROOF] = [...PICTURES.keys()];

function image(attachmentId: string | undefined, filename: string) {
  return {
    type: "file" as const,
    mediaType: "image/webp",
    url: `/api/attachments/${attachmentId}`,
    filename,
  };
}

function document(filename: string, mediaType: string) {
  return {
    type: "file" as const,
    mediaType,
    url: `/api/attachments/${id().replace("9000", "8000")}`,
    filename,
  };
}

/** The viewer's messages, with inline pictures for the share's images. */
function shared(messages: readonly ChatUIMessage[]): SharedChatMessage[] {
  return messages.map((message) => {
    const viewer = sharedMessage(message, STORY_SHARE_ID);
    return {
      ...viewer,
      parts: viewer.parts.map((part) => {
        if (part.type !== "file") {
          return part;
        }
        const ids = sharedAttachmentFromUrl(part.url);
        const picture = ids ? PICTURES.get(ids.attachmentId) : undefined;
        return picture ? { ...part, url: picture } : part;
      }),
    };
  });
}

function chat(
  messages: readonly ChatUIMessage[],
  extra: Partial<SharedChat> = {},
): SharedChat {
  return {
    shareId: STORY_SHARE_ID,
    title: "Kitchen renovation plan",
    snapshotAt: SNAPSHOT_AT,
    access: "invited",
    sharedByName: "Ada Lovelace",
    reportable: false,
    messages: shared(messages),
    ...extra,
  };
}

const RENOVATION: ChatUIMessage[] = [
  user("Here's the floor plan and two photos. Where should the island go?", [
    image(PLAN, "floor-plan.webp"),
    image(KITCHEN, "kitchen.webp"),
    document(
      "Renovation budget.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
    document("Contractor quote.pdf", "application/pdf"),
  ]),
  assistant(
    [
      { type: "step-start" },
      {
        type: "reasoning",
        text: "The plan shows a 4.2 m wall with the window centred. An island needs about 1 m of clearance on each working side.",
        state: "done",
      },
      {
        type: "text",
        text: "Put the island **parallel to the window wall**, 1.1 m from the counter.\n\n- It keeps the sink, hob and fridge within a few steps of each other.\n- It leaves 1.2 m to the garden door, so the path stays clear.\n\nThe quote's cabinet line fits that layout without changes.",
        state: "done",
      },
    ],
    { status: "completed", reasoningMs: [3200] },
  ),
];

const TOOL_TURNS: ChatUIMessage[] = [
  ...TOOL_THREAD,
  user("And what time is it here?"),
  assistant(
    [
      { type: "step-start" },
      {
        type: "tool-getCurrentTime",
        toolCallId: "call-own-zone",
        state: "output-available",
        input: {},
        output: {
          timeZone: "Europe/Berlin",
          iso: "2026-12-14T15:30:00.000Z",
          local: "Monday, 14 December 2026, 16:30",
          utcOffset: "GMT+01:00",
          userTimeZone: true,
        },
      },
      { type: "step-start" },
      { type: "text", text: "It's **16:30** where you are.", state: "done" },
    ],
    { status: "completed" },
  ),
  user("Email me a reminder to book the electrician."),
  assistant([
    { type: "step-start" },
    {
      type: "tool-sendNoteToSelf",
      toolCallId: "call-note",
      state: "output-available",
      input: {
        subject: "Book the electrician",
        body: "Call Hartmann Elektro before Friday about the island's sockets.",
      },
      output: {
        sent: true,
        to: "ada@example.com",
        sentAt: "2026-12-14T15:31:00.000Z",
      },
      approval: { id: "approval-note", approved: true },
    },
    { type: "step-start" },
    { type: "text", text: "Sent.", state: "done" },
  ]),
  ...DECLINED_THREAD,
  ...ANSWERED_QUESTION_THREAD,
];

export const SHARED_INVITED = chat([...SHORT_THREAD, ...RENOVATION]);

export const SHARED_PUBLIC = chat([...SHORT_THREAD, ...RENOVATION], {
  access: "public",
  sharedByName: null,
});

export const SHARED_OWNER = chat([...SHORT_THREAD, ...RENOVATION], {
  access: "owner",
  chatId: STORY_CHAT_ID,
});

export const SHARED_LONG = chat([
  ...RENOVATION,
  ...longThread(5),
  user("Two more photos, from upstairs.", [
    image(GARDEN, "garden.webp"),
    image(ROOF, "roof.webp"),
    image(PLAN, "floor-plan.webp"),
    image(KITCHEN, "kitchen.webp"),
    image(GARDEN, "garden-2.webp"),
    document(
      "Planning permission.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
  ]),
  assistant([
    {
      type: "text",
      text: "The roof photo shows the skylight frame is sound; the garden photos match the plan.",
      state: "done",
    },
  ]),
]);

export const SHARED_TOOLS = chat(TOOL_TURNS, {
  title: "Times, notes and a launch post",
});

export const SHARED_WAITING_APPROVAL = chat(
  [...TOOL_THREAD, ...APPROVAL_THREAD],
  { title: "Milk reminder" },
);

export const SHARED_WAITING_PERMISSION = chat(PERMISSION_THREAD, {
  title: "Draft rewrite",
});

export const SHARED_WAITING_ANSWER = chat(QUESTION_THREAD, {
  title: "Launch post",
});

export const SHARED_STOPPED = chat(
  [
    user("Write a long essay about rivers."),
    assistant(
      [
        {
          type: "text",
          text: "Rivers shape the land they cross. Over thousands of years a river",
          state: "done",
        },
      ],
      { status: "stopped" },
    ),
    user("Go on."),
    assistant(
      [{ type: "text", text: "Where it slows down, a river", state: "done" }],
      { status: "completed", finishReason: "length" },
    ),
    user("Try again, shorter."),
    assistant([], { status: "failed" }),
  ],
  { title: "Rivers" },
);

const HUGE_CODE = `\`\`\`ts
${Array.from(
  { length: 120 },
  (_, index) =>
    `export const handler${index} = async (request: Request): Promise<Response> => new Response(JSON.stringify({ index: ${index}, path: new URL(request.url).pathname, receivedAt: Date.now() }), { headers: { "content-type": "application/json" } });`,
).join("\n")}
\`\`\``;

/** Every limit at once: long title and name, unbreakable strings, huge code. */
export const SHARED_WORST_CASE = chat(
  [
    user(
      "https://status.example.com/regions/asia-pacific/singapore-and-sydney-datacenters/incidents/2026-12-14T15:30:00Z?expand=timeline,affected-services,customer-communications",
      [
        document(
          "Quarterly_board_report_final_FINAL_v12_reviewed_by_legal_and_finance_2026-12-14.pdf",
          "application/pdf",
        ),
        document("x", "application/octet-stream"),
      ],
    ),
    assistant([
      {
        type: "text",
        text: `Here is every handler, one per line:\n\n${HUGE_CODE}\n\nAnd the identifier you asked about: \`Supercalifragilisticexpialidocious_unbreakable_identifier_name_that_never_ends_0123456789\`.`,
        state: "done",
      },
    ]),
    user("日本語でも説明してください。🚀🔥"),
    assistant([
      {
        type: "text",
        text: "はい。各ハンドラーはリクエストのパスを読み取り、JSON で返します。",
        state: "done",
      },
    ]),
  ],
  {
    title:
      "A remarkably long conversation title that keeps going well past the width of the page so it has to wrap across several lines without breaking the layout_and_an_unbreakable_identifier_at_the_end",
    sharedByName:
      "Aleksandra Wiśniewska-Kowalczyk-Montgomery-Fitzgerald of Northwind Industries Holdings",
  },
);

export const SHARED_UNTITLED_EMPTY = chat([], { title: null });

/** A web search and a page read: the query and sources, never page text. */
export const SHARED_WEB = chat(SEARCH_THREAD, {
  title: "Durable workflows and crashes",
});

/*
 * Connections, owner side, as stored: a Connect card the owner answered
 * (Google Docs connected afterwards), then a batch that ran in the app.
 * The sanitiser keeps the apps, the action names and how it went only.
 */
const CONNECTION_TURNS = [
  user("Put the launch notes in a Google Doc and tell the team on Slack."),
  assistant([
    { type: "step-start" },
    {
      type: "tool-COMPOSIO_SEARCH_TOOLS",
      toolCallId: "call-c-search",
      state: "output-available",
      input: {
        queries: [{ use_case: "create a google doc for ada@example.com" }],
        session: { generate_id: true },
      },
      output: {
        session_id: "sess_story",
        toolkit_connection_statuses: [
          { toolkit: "googledocs", status: "not_connected" },
          { toolkit: "slack", connected_account_id: "ca_1", status: "ok" },
        ],
      },
    },
    { type: "step-start" },
    {
      type: "tool-COMPOSIO_MANAGE_CONNECTIONS",
      toolCallId: "call-c-manage",
      state: "output-available",
      input: { toolkits: ["googledocs", "slack"], session_id: "sess_story" },
      output: {
        connections: [
          {
            toolkit: "googledocs",
            name: "Google Docs",
            logoUrl: null,
            status: "needs-connection",
          },
          {
            toolkit: "slack",
            name: "Slack",
            logoUrl: null,
            status: "connected",
          },
        ],
        instructions: "Ask the user to connect.",
      },
    },
    { type: "step-start" },
    {
      type: "text",
      text: "Connect Google Docs, then I'll write the notes.",
      state: "done",
    },
  ]),
  user("Done, it's connected."),
  assistant(
    [
      { type: "step-start" },
      {
        type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
        toolCallId: "call-c-run",
        state: "output-available",
        input: {
          tools: [
            {
              tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
              arguments: { title: "Launch notes", markdown_text: "# Launch" },
            },
            {
              tool_slug: "SLACK_SEND_MESSAGE",
              arguments: { channel: "#launch", text: "Notes are up." },
            },
          ],
          thought: "Create the doc, then post in the channel.",
          session_id: "sess_story",
        },
        output: {
          results: [
            { response: { data: { documentId: "doc_1" } } },
            { response: { data: { ts: "1765720000.0001" } } },
          ],
        },
      },
      { type: "step-start" },
      {
        type: "text",
        text: "The **Launch notes** document is created and the team has the link in #launch.",
        state: "done",
      },
    ],
    { status: "completed", reasoningMs: [700] },
  ),
] as unknown as ChatUIMessage[];

/** A Connect card (read-only for a viewer) and an executed action. */
export const SHARED_CONNECTIONS = chat(CONNECTION_TURNS, {
  title: "Launch notes in Google Docs",
});

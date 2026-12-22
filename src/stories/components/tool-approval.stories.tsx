import { AssistantMessage } from "@/components/chat/chat-message";
import { ChatTrayProvider } from "@/components/chat/chat-tray";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { StoryComposer, useStoryTray } from "@/stories/fixtures/tray-story";

/*
 * Approvals with real shapes: actions in connected apps
 * (`COMPOSIO_MULTI_EXECUTE_TOOL` with a write, in the `ask` mode) wait in
 * the message as one line, and the request sits on the composer, saying
 * what would run in words: the app, the action and its main arguments,
 * never JSON; secrets are masked. And the same tools in the `bypass` mode:
 * they ran without asking, so they are ordinary rows, never an answered
 * approval.
 */

const TIMES = { times: new Map(), measuring: () => false };

type Part = ChatUIMessage["parts"][number];

function message(
  id: string,
  parts: unknown[],
  status: "awaiting-approval" | "completed" = "awaiting-approval",
): ChatUIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "step-start" }, ...(parts as Part[])],
    metadata: { status, runId: `run-${id}` },
  } as ChatUIMessage;
}

function execute(
  tools: { tool_slug: string; arguments: Record<string, unknown> }[],
): unknown {
  return {
    type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
    toolCallId: `call-${tools.map((tool) => tool.tool_slug).join("-")}`,
    state: "approval-requested",
    input: { tools, thought: "Do what the user asked." },
    approval: { id: "approval-1" },
  };
}

const ONE_ACTION = message("one", [
  { type: "text", text: "I'll create the document now.", state: "done" },
  execute([
    {
      tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
      arguments: {
        title: "Meeting notes",
        markdown_text: "# Meeting notes\n\n- Launch moved to Friday",
      },
    },
  ]),
]);

const SEVERAL_APPS = message("several", [
  execute([
    {
      tool_slug: "GMAIL_SEND_EMAIL",
      arguments: {
        recipient_email: "team@example.com",
        subject: "Launch moved to Friday",
        body: "Hi all, the launch moves to Friday. Details in the doc.",
        cc: ["ada@example.com", "grace@example.com"],
        is_html: false,
      },
    },
    {
      tool_slug: "SLACK_SEND_MESSAGE",
      arguments: { channel: "#launch", text: "Launch moved to Friday 🚀" },
    },
    {
      tool_slug: "GOOGLECALENDAR_UPDATE_EVENT",
      arguments: {
        event_id: "7k2m9q",
        start_datetime: "2026-12-18T10:00:00Z",
        attendees: [{ email: "team@example.com" }],
      },
    },
    {
      tool_slug: "NOTION_CREATE_PAGE",
      arguments: { parent_id: "a1b2c3", title: "Launch checklist" },
    },
    {
      tool_slug: "LINEAR_CREATE_ISSUE",
      arguments: { team_id: "ENG", title: "Update launch date on site" },
    },
  ]),
]);

const LONG_ARGUMENTS = message("long", [
  execute([
    {
      tool_slug: "GMAIL_SEND_EMAIL",
      arguments: {
        recipient_email:
          "a.very.long.mailbox.name.that.does.not.break@subdomain.example-company-with-a-long-name.com",
        subject:
          "Re: Re: Fwd: Quarterly planning — follow-ups from Tuesday's meeting, action items, owners and deadlines for every workstream",
        body: "Hello team,\n\n".concat(
          "Following up on our planning session. ".repeat(40),
        ),
        api_key: "sk-live-1234567890",
        access_token: "ya29.a0AfH6SMB",
        attachment: {
          name: "plan.pdf",
          mimetype: "application/pdf",
          s3key: "x",
        },
      },
    },
  ]),
]);

const TWENTY_ARGUMENTS = message("twenty", [
  execute([
    {
      tool_slug: "HUBSPOT_CREATE_CONTACT",
      arguments: Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [
          `custom_property_${index + 1}`,
          `Value ${index + 1}`,
        ]),
      ),
    },
  ]),
]);

const NON_LATIN = message("non-latin", [
  execute([
    {
      tool_slug: "SLACK_SEND_MESSAGE",
      arguments: {
        channel: "#東京オフィス",
        text: "明日の会議は午後3時に変更になりました。よろしくお願いします。",
      },
    },
    {
      tool_slug: "GMAIL_SEND_EMAIL",
      arguments: {
        recipient_email: "olga@example.ru",
        subject: "Встреча перенесена на пятницу",
        body: "مرحبا، تم تأجيل الاجتماع إلى يوم الجمعة.",
      },
    },
  ]),
]);

const BYPASS = message(
  "bypass",
  [
    {
      type: "tool-sendNoteToSelf",
      toolCallId: "call-note",
      state: "output-available",
      input: {
        subject: "Buy milk",
        body: "On the way home, pick up milk (oat, 1 L).",
      },
      output: { to: "ada@example.com", sent: true },
    },
    {
      type: "tool-requestApproval",
      toolCallId: "call-permission",
      state: "output-available",
      input: {
        action: "Rewrite all 12 sections of your draft",
        details: "This replaces the current text.",
      },
      output: { approved: true },
    },
    {
      type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
      toolCallId: "call-execute",
      state: "output-available",
      input: {
        tools: [
          {
            tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
            arguments: { title: "Meeting notes" },
          },
        ],
      },
      output: { results: [], error_count: 0, total_count: 1 },
    },
    {
      type: "text",
      text: "Done: the note is sent, the draft rewritten and the document created.",
      state: "done",
    },
  ],
  "completed",
);

const CODE = `import matplotlib.pyplot as plt

months = ["Jan", "Feb", "Mar"]
plt.bar(months, [42, 45, 51])
plt.savefig("/mnt/files/sales.png")
result, error = upload_local_file("/mnt/files/sales.png")  # a long comment that runs well past the edge of the block, so the line has to wrap
print(error or result["s3_url"])`;

function code(state: "approval-requested" | "output-available"): unknown {
  return {
    type: "tool-COMPOSIO_REMOTE_WORKBENCH",
    toolCallId: `call-code-${state}`,
    state,
    input: { code_to_execute: CODE },
    ...(state === "approval-requested"
      ? { approval: { id: "approval-code" } }
      : { output: { stdout: "", stderr: "", results: "" } }),
  };
}

const CODE_REQUEST = message("code", [code("approval-requested")]);
const CODE_BYPASS = message(
  "code-bypass",
  [
    code("output-available"),
    { type: "text", text: "The chart is ready.", state: "done" },
  ],
  "completed",
);

function Thread({ messages: initial }: { messages: ChatUIMessage[] }) {
  const { messages, tray } = useStoryTray(initial, {});
  const asks = initial.at(-1)?.metadata?.status === "awaiting-approval";
  return (
    <ChatTrayProvider value={tray.value}>
      <ReasoningTimesProvider times={TIMES}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {messages.map((item, position) => (
            <AssistantMessage
              key={item.id}
              message={item}
              streaming={false}
              isLast={position === messages.length - 1}
            />
          ))}
          {asks ? <StoryComposer tray={tray.tray} /> : null}
        </div>
      </ReasoningTimesProvider>
    </ChatTrayProvider>
  );
}

export const stories: StoryFile = {
  description:
    "Approving actions in connected apps, in words, and the same tools when the user chose to let the assistant act without asking.",
  layout: "padded",
  stories: [
    {
      name: "One action",
      render: () => <Thread messages={[ONE_ACTION]} />,
    },
    {
      name: "Several apps",
      description:
        "Five actions in four apps: four shown, the rest behind a button.",
      render: () => <Thread messages={[SEVERAL_APPS]} />,
    },
    {
      name: "Long arguments",
      description:
        "An unbreakable address, a long subject and body (cut), a nested value (summarised) and secrets (masked).",
      render: () => <Thread messages={[LONG_ARGUMENTS]} />,
    },
    {
      name: "Twenty arguments",
      render: () => <Thread messages={[TWENTY_ARGUMENTS]} />,
    },
    {
      name: "Non-Latin text",
      render: () => <Thread messages={[NON_LATIN]} />,
    },
    {
      name: "Run code",
      description: "All of the code, wrapped, before it runs.",
      render: () => <Thread messages={[CODE_REQUEST]} />,
    },
    {
      name: "Ran code without asking",
      description: "The bypass mode: the row opens onto the code that ran.",
      render: () => <Thread messages={[CODE_BYPASS]} />,
    },
    {
      name: "Acted without asking",
      description:
        "The bypass mode: the note, the go-ahead and the app action are rows saying what happened.",
      render: () => <Thread messages={[BYPASS]} />,
    },
  ],
};

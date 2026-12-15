import { useState } from "react";
import { AssistantMessage } from "@/components/chat/chat-message";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";

/*
 * Approvals in a message, with real shapes: actions in connected apps
 * (`COMPOSIO_MULTI_EXECUTE_TOOL` with a write, in the `ask` mode) say what
 * would run in words — the app, the action and its main arguments, never
 * JSON; secrets are masked. And the same tools in the `bypass` mode: they
 * ran without asking, so they are an ordinary card (or, for app actions, a
 * line in the thinking block), never an answered approval.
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

function Thread({ messages }: { messages: ChatUIMessage[] }) {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  return (
    <ReasoningTimesProvider times={TIMES}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
        {messages.map((item) => (
          <AssistantMessage
            key={item.id}
            message={answered(item, answers[item.id])}
            streaming={false}
            isLast
            onApproval={(_id, approved) =>
              setAnswers((current) => ({ ...current, [item.id]: approved }))
            }
          />
        ))}
      </div>
    </ReasoningTimesProvider>
  );
}

/** The card settles into the answer card once Run or Decline is pressed. */
function answered(item: ChatUIMessage, approved: boolean | undefined) {
  if (approved === undefined) {
    return item;
  }
  return {
    ...item,
    parts: item.parts.map((part) =>
      part.type === "tool-COMPOSIO_MULTI_EXECUTE_TOOL" &&
      part.state === "approval-requested"
        ? {
            ...part,
            state: "approval-responded",
            approval: { id: part.approval.id, approved },
          }
        : part,
    ),
  } as ChatUIMessage;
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
      name: "Acted without asking",
      description:
        "The bypass mode: the note and the go-ahead are ordinary cards saying what happened; the app action is a line in the thinking block.",
      render: () => <Thread messages={[BYPASS]} />,
    },
  ],
};

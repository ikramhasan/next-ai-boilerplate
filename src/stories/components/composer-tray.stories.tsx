import { AssistantMessage } from "@/components/chat/chat-message";
import { ChatTrayProvider } from "@/components/chat/chat-tray";
import { ConnectCardView } from "@/components/chat/connect-card";
import type { ConnectRow } from "@/components/chat/connect-card-state";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { AskUserInput } from "@/lib/ai/tools/schemas";
import { LENGTH_THREAD, PAUSED_THREAD } from "@/stories/fixtures/chat-fixtures";
import {
  ConnectedTray,
  StoryComposer,
  useStoryTray,
} from "@/stories/fixtures/tray-story";

/*
 * What the latest answer waits for, on the composer: an approval, the
 * questions (one at a time; a typed answer comes from the composer's
 * field), or apps to connect, then Continue. The message keeps one waiting
 * line; answering settles it into a row.
 */

const TIMES = { times: new Map(), measuring: () => false };

type Part = ChatUIMessage["parts"][number];

function message(
  id: string,
  parts: unknown[],
  status: "awaiting-approval" | "awaiting-input",
): ChatUIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "step-start" }, ...(parts as Part[])],
    metadata: { status, runId: `run-${id}` },
  } as ChatUIMessage;
}

const text = (value: string) => ({ type: "text", text: value, state: "done" });

function execute(
  id: string,
  tools: { tool_slug: string; arguments: Record<string, unknown> }[],
) {
  return {
    type: "tool-COMPOSIO_MULTI_EXECUTE_TOOL",
    toolCallId: `call-${id}`,
    state: "approval-requested",
    input: { tools, thought: "Do what the user asked." },
    approval: { id: `approval-${id}` },
  };
}

function ask(id: string, input: AskUserInput) {
  return {
    type: "tool-askUser",
    toolCallId: `call-${id}`,
    state: "input-available",
    input,
  };
}

const NOTE = message(
  "note",
  [
    {
      type: "tool-sendNoteToSelf",
      toolCallId: "call-note",
      state: "approval-requested",
      input: {
        subject: "Buy milk",
        body: "On the way home, pick up milk (oat, 1 L).",
      },
      approval: { id: "approval-note" },
    },
  ],
  "awaiting-approval",
);

const ONE_ACTION = message(
  "one-action",
  [
    text("I'll create the document now."),
    execute("one-action", [
      {
        tool_slug: "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN",
        arguments: {
          title: "Meeting notes",
          markdown_text: "# Meeting notes\n\n- Launch moved to Friday",
        },
      },
    ]),
  ],
  "awaiting-approval",
);

const FIVE_ACTIONS = message(
  "five-actions",
  [
    execute("five-actions", [
      {
        tool_slug: "GMAIL_SEND_EMAIL",
        arguments: {
          recipient_email: "team@example.com",
          subject: "Launch moved to Friday",
          body: "Hi all, the launch moves to Friday. Details in the doc.",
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
  ],
  "awaiting-approval",
);

const SINGLE_QUESTION = message(
  "single",
  [
    ask("single", {
      questions: [
        {
          id: "audience",
          question: "Who is the launch post for?",
          type: "single",
          options: [
            { id: "developers", label: "Developers" },
            { id: "designers", label: "Designers" },
            { id: "everyone", label: "Everyone" },
          ],
          allowOther: true,
        },
      ],
    }),
  ],
  "awaiting-input",
);

const QUESTIONS = message(
  "several",
  [
    text("A few quick questions first."),
    ask("several", {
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
    }),
  ],
  "awaiting-input",
);

const TEXT_QUESTION = message(
  "text",
  [
    ask("text", {
      questions: [
        { id: "date", question: "When does it go out?", type: "text" },
      ],
    }),
  ],
  "awaiting-input",
);

const [, PAUSED] = PAUSED_THREAD;
const [, LENGTH] = LENGTH_THREAD;

/** The latest answer with its waiting line, and the tray on the composer. */
function Waiting({ message: initial }: { message: ChatUIMessage }) {
  const { messages, tray, draft } = useStoryTray([initial], {});
  return (
    <ChatTrayProvider value={tray.value}>
      <ReasoningTimesProvider times={TIMES}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {messages.map((item) => (
            <AssistantMessage
              key={item.id}
              message={item}
              streaming={false}
              isLast
            />
          ))}
          <StoryComposer tray={tray.tray} typed={tray.typed} draft={draft} />
        </div>
      </ReasoningTimesProvider>
    </ChatTrayProvider>
  );
}

function app(
  slug: string,
  name: string,
  status: ConnectRow["status"],
): ConnectRow {
  return { slug, name, logoUrl: null, status };
}

const noop = () => undefined;

function Composer({ tray }: { tray: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col">
      <StoryComposer tray={tray} />
    </div>
  );
}

export const stories: StoryFile = {
  description: "What the latest answer waits for, on the composer.",
  layout: "padded",
  stories: [
    {
      name: "Approval",
      render: () => <Waiting message={NOTE} />,
    },
    {
      name: "Approval, one action",
      render: () => <Waiting message={ONE_ACTION} />,
    },
    {
      name: "Approval, five actions",
      description: "Four shown, the rest behind a button.",
      render: () => <Waiting message={FIVE_ACTIONS} />,
    },
    {
      name: "Question",
      description: "A pick moves on; Something else is typed in the composer.",
      render: () => <Waiting message={SINGLE_QUESTION} />,
    },
    {
      name: "Questions",
      render: () => <Waiting message={QUESTIONS} />,
    },
    {
      name: "Typed answer",
      render: () => <Waiting message={TEXT_QUESTION} />,
    },
    {
      name: "Connect one app",
      render: () => (
        <Composer
          tray={
            <ConnectCardView
              rows={[app("googledocs", "Google Docs", "needs-connection")]}
              onDismiss={noop}
            />
          }
        />
      ),
    },
    {
      name: "Connect several apps",
      render: () => (
        <Composer
          tray={
            <ConnectCardView
              rows={[
                app("googledocs", "Google Docs", "needs-connection"),
                app("slack", "Slack", "needs-connection"),
                app("gmail", "Gmail", "connected"),
              ]}
              onDismiss={noop}
            />
          }
        />
      ),
    },
    {
      name: "All connected",
      render: () => (
        <Composer
          tray={
            <ConnectedTray
              rows={[
                app("googledocs", "Google Docs", "connected"),
                app("slack", "Slack", "connected"),
              ]}
            />
          }
        />
      ),
    },
    {
      name: "Paused",
      description: "The answer reached the step limit or a timeout.",
      render: () => (PAUSED ? <Waiting message={PAUSED} /> : null),
    },
    {
      name: "Length limit",
      render: () => (LENGTH ? <Waiting message={LENGTH} /> : null),
    },
  ],
};

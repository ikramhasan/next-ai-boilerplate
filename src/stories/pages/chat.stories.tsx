import { useEffect, useState } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import type { BranchOriginValue } from "@/components/chat/branch-origin";
import { ChatPageSkeleton } from "@/components/chat/chat-page-skeleton";
import { Composer, type ComposerContext } from "@/components/chat/composer";
import { CONTENT_WIDTH } from "@/components/chat/content-width";
import {
  MessageList,
  MockBanner,
  NewChatWelcome,
} from "@/components/chat/conversation";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { redactMessage } from "@/lib/ai/chat/usage-visibility";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";
import type { CreditMeterBalance } from "@/lib/credits/meter-state";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import {
  APPROVAL_THREAD,
  ATTACHMENT_THREAD,
  CREDIT_BALANCE,
  errorThread,
  LIST_ITEMS,
  longThread,
  QUESTION_THREAD,
  SHORT_THREAD,
  STREAMING_THREAD,
} from "@/stories/fixtures/chat-fixtures";
import { useStoryTray } from "@/stories/fixtures/tray-story";

/*
 * The chat page assembled from the same presentational parts the app uses,
 * fed from fixtures (no server). Streaming is simulated.
 */

const TIMES = { times: new Map(), measuring: () => false };
const LONG = longThread(150);
const RATE_LIMITED = errorThread(
  "rate-limited",
  "Claude is receiving too many requests right now.",
  30,
);
const OUT_OF_CREDITS = errorThread(
  "out-of-credits",
  "You've used all of your plan's credits, so new answers can't be written.",
);
const LOW_BALANCE: CreditMeterBalance = {
  grantedMicros: 500_000_000,
  usedMicros: 452_400_000,
  remainingMicros: 47_600_000,
};
const NO_BALANCE: CreditMeterBalance = {
  grantedMicros: 500_000_000,
  usedMicros: 503_120_000,
  remainingMicros: -3_120_000,
};
const STREAM_TEXT =
  "A vector database stores **embeddings**: lists of numbers that place similar things near each other. To answer a query it embeds the question the same way, then finds the stored vectors closest to it with an approximate nearest-neighbour index such as HNSW.\n\n1. Embed the documents.\n2. Index the vectors.\n3. Embed the query and search.";

function useSimulatedStream(
  base: ChatUIMessage[],
  enabled: boolean,
): ChatUIMessage[] {
  const [length, setLength] = useState(enabled ? 0 : STREAM_TEXT.length);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const timer = setInterval(
      () => setLength((value) => (value >= STREAM_TEXT.length ? 0 : value + 6)),
      60,
    );
    return () => clearInterval(timer);
  }, [enabled]);
  if (!enabled) {
    return base;
  }
  const last = base.at(-1);
  if (!last) {
    return base;
  }
  return [
    ...base.slice(0, -1),
    {
      ...last,
      parts: [
        ...last.parts.filter((part) => part.type !== "text"),
        {
          type: "text",
          text: STREAM_TEXT.slice(0, length),
          state: "streaming",
        },
      ],
    },
  ];
}

/** Long enough to see the button wait. */
const letBranchWait = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 1500));

const BRANCHED = [
  ...SHORT_THREAD.map((message) => ({
    ...message,
    metadata: { ...message.metadata, branched: true as const },
  })),
  ...longThread(1),
];
const ORIGIN: BranchOriginValue = {
  chatId: "00000000-0000-4000-8000-000000000001",
  messageId: "00000000-0000-4000-8000-000000000002",
  title: "Quarterly report summary",
  onOpen: () => undefined,
};
const LONG_ORIGIN: BranchOriginValue = {
  ...ORIGIN,
  title:
    "Branch 12 · Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft এবং ত্রৈমাসিক প্রতিবেদন 🧭🧭",
};

/** What the composer's context meter gets: token figures for admins only. */
function contextFor(
  hasMessages: boolean,
  admin: boolean,
): ComposerContext | undefined {
  if (!hasMessages) {
    return undefined;
  }
  return admin ? { used: 20_116, limit: 1_000_000 } : { percent: 2 };
}

function ChatPage({
  title,
  messages: initial = [],
  streaming = false,
  connection = { status: "connected" },
  mock = true,
  admin = false,
  balance = CREDIT_BALANCE,
  branchOrigin,
}: {
  title?: string;
  messages?: ChatUIMessage[];
  streaming?: boolean;
  connection?: ConnectionState;
  mock?: boolean;
  /**
   * An admin sees the usage popover, token figures and an unlimited meter;
   * everyone else gets what the server's redaction leaves (credits, a
   * context percentage).
   */
  admin?: boolean;
  balance?: CreditMeterBalance;
  /** A branched chat: the chat it came from (null: deleted). */
  branchOrigin?: BranchOriginValue | null;
}) {
  const visible = initial.map((message) =>
    redactMessage(message, { showUsage: admin }),
  );
  const { messages: settled, tray } = useStoryTray(visible, {
    busy: streaming,
  });
  const messages = useSimulatedStream(settled, streaming);
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-6", effort: "medium" });
  const last = messages.at(-1);
  return (
    <AppStoryFrame
      activeId={title ? (LIST_ITEMS[3]?.id ?? null) : null}
      balance={balance}
      unlimited={admin}
    >
      <ReasoningTimesProvider times={TIMES}>
        <div className="flex h-dvh min-h-0 flex-col">
          <AppHeader title={title ?? null} onNewChat={() => undefined} />
          {mock ? <MockBanner /> : null}
          {messages.length === 0 ? (
            <NewChatWelcome name="Ada" onSuggestion={setDraft} />
          ) : (
            <MessageList
              messages={messages}
              streamingId={streaming && last ? last.id : null}
              submitted={false}
              busy={streaming}
              onRegenerate={() => undefined}
              onBranchOff={letBranchWait}
              branchOrigin={branchOrigin}
              tray={tray.value}
            />
          )}
          <div
            className={`${CONTENT_WIDTH} shrink-0 pb-[max(env(safe-area-inset-bottom),0.75rem)]`}
          >
            <Composer
              value={draft}
              onValueChange={setDraft}
              onSubmit={() => {
                const text = draft.trim();
                if (tray.typed && text) {
                  tray.typed.answer(text);
                }
                setDraft("");
              }}
              tray={tray.tray}
              placeholder={tray.typed?.placeholder}
              onStop={() => undefined}
              status={streaming ? "streaming" : "ready"}
              attachments={[]}
              onAddFiles={() => undefined}
              onRemoveAttachment={() => undefined}
              onRetryAttachment={() => undefined}
              queue={[]}
              onRemoveQueued={() => undefined}
              onEditQueued={() => undefined}
              model={selection.model}
              effort={selection.effort}
              onModelChange={setSelection}
              context={contextFor(messages.length > 0, admin)}
              connection={connection}
              footer="AI can make mistakes. Check important information."
            />
          </div>
        </div>
      </ReasoningTimesProvider>
    </AppStoryFrame>
  );
}

function said(
  id: string,
  role: "user" | "assistant",
  text: string,
): ChatUIMessage {
  return { id, role, parts: [{ type: "text", text }] };
}

const TIMELINE_WORST: ChatUIMessage[] = [
  said("tl-1", "user", "Why does this happen, and what can I do? ".repeat(20)),
  said(
    "tl-2",
    "assistant",
    `## Short answer\n\n- **It depends** on [the setup](https://example.com)\n\n${"A long explanation follows. ".repeat(30)}`,
  ),
  said("tl-3", "user", "https://example.com/".padEnd(240, "unbroken")),
  said("tl-4", "assistant", "x".repeat(300)),
  {
    id: "tl-5",
    role: "user",
    parts: [
      {
        type: "file",
        mediaType: "application/pdf",
        filename: "quarterly-report-final-v7-really-final.pdf",
        url: "",
      },
    ],
  },
  said("tl-6", "assistant", "Ok."),
  said("tl-7", "user", "এই প্রতিবেদনের মূল কথাগুলো সংক্ষেপে বলো"),
  said("tl-8", "assistant", "প্রতিবেদনের মূল কথা তিনটি।"),
  said("tl-9", "user", "?"),
];

export const stories: StoryFile = {
  description:
    "The chat page in the app shell: the sidebar with the conversation list, the conversation, and the composer. Switch the viewport to Mobile to see the sidebar become a sheet.",
  layout: "fullscreen",
  stories: [
    { name: "New chat", render: () => <ChatPage /> },
    {
      name: "Conversation",
      description:
        "As a user sees it: credits under the answer, the context as a percentage, the credit meter above the account menu.",
      render: () => (
        <ChatPage title="Quarterly report summary" messages={SHORT_THREAD} />
      ),
    },
    {
      name: "Conversation (admin)",
      description:
        "As an admin sees it: the usage popover, token figures in the context meter, and a meter that is metered but not limited.",
      render: () => (
        <ChatPage
          title="Quarterly report summary"
          messages={SHORT_THREAD}
          admin
        />
      ),
    },
    {
      name: "Running low",
      render: () => (
        <ChatPage
          title="Quarterly report summary"
          messages={SHORT_THREAD}
          balance={LOW_BALANCE}
        />
      ),
    },
    {
      name: "Out of credits",
      description:
        "The turn was refused: the error and the meter's exhausted state say the same thing.",
      render: () => (
        <ChatPage
          title="Typography"
          messages={OUT_OF_CREDITS}
          balance={NO_BALANCE}
        />
      ),
    },
    {
      name: "Streaming",
      render: () => (
        <ChatPage
          title="Vector databases"
          messages={STREAMING_THREAD}
          streaming
        />
      ),
    },
    {
      name: "Reconnecting",
      render: () => (
        <ChatPage
          title="Vector databases"
          messages={STREAMING_THREAD}
          streaming
          connection={{ status: "reconnecting", attempt: 2 }}
        />
      ),
    },
    {
      name: "Long thread",
      description: "300 messages.",
      render: () => <ChatPage title="A long conversation" messages={LONG} />,
    },
    {
      name: "Timeline, worst case",
      description:
        "Point at the margin left of the messages: a tick for each question. A long question, one without spaces, one that is only a file, one in Bengali, and one without an answer yet.",
      render: () => <ChatPage title="Timeline" messages={TIMELINE_WORST} />,
    },
    {
      name: "Branched",
      description:
        "A chat branched off another: a line where its own messages begin, linking to the answer it came from. Copied answers show no credits.",
      render: () => (
        <ChatPage
          title="Branch · Quarterly report summary"
          messages={BRANCHED}
          branchOrigin={ORIGIN}
        />
      ),
    },
    {
      name: "Branched, worst case",
      render: () => (
        <ChatPage
          title={LONG_ORIGIN.title}
          messages={BRANCHED}
          branchOrigin={LONG_ORIGIN}
        />
      ),
    },
    {
      name: "Branched, original deleted",
      render: () => (
        <ChatPage
          title="Branch · Quarterly report summary"
          messages={BRANCHED}
          branchOrigin={null}
        />
      ),
    },
    {
      name: "Approval pending",
      render: () => (
        <ChatPage title="Note to self" messages={APPROVAL_THREAD} />
      ),
    },
    {
      name: "Questions",
      render: () => <ChatPage title="Launch post" messages={QUESTION_THREAD} />,
    },
    {
      name: "Attachments",
      render: () => <ChatPage title="Charts" messages={ATTACHMENT_THREAD} />,
    },
    {
      name: "Rate limited",
      render: () => <ChatPage title="Typography" messages={RATE_LIMITED} />,
    },
    {
      name: "Loading",
      render: () => (
        <AppStoryFrame>
          <ChatPageSkeleton mock />
        </AppStoryFrame>
      ),
    },
  ],
};

import {
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PaperclipIcon,
  RefreshCwIcon,
  SquareIcon,
  TableIcon,
  TerminalIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireItem,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

const CHART_SCRIPT = `import pandas as pd
import matplotlib.pyplot as plt

df = pd.read_excel("q3-channel-performance.xlsx")
top = df.nlargest(3, "revenue")

plt.bar(top["channel"], top["revenue"], color="#3b82f6")
plt.title("Q3 revenue by channel")
plt.savefig("q3-top-channels.png", dpi=200)
`;

// ── Shared parts ─────────────────────────────────────────────────────────────

const ACTIONS = [
  { label: "Copy", icon: CopyIcon },
  { label: "Good response", icon: ThumbsUpIcon },
  { label: "Bad response", icon: ThumbsDownIcon },
  { label: "Regenerate", icon: RefreshCwIcon },
] as const;

function MessageActions() {
  return (
    <MessageFooter>
      {ACTIONS.map(({ label, icon: Icon }) => (
        <Tooltip key={label}>
          <TooltipTrigger
            render={
              <Button size="icon-sm" variant="ghost" aria-label={label} />
            }
          >
            <Icon />
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ))}
    </MessageFooter>
  );
}

function UserMessage({
  children,
  attachments,
}: {
  children: ReactNode;
  attachments?: ReactNode;
}) {
  return (
    <Message align="end">
      <MessageContent>
        {attachments}
        <Bubble align="end">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

function AssistantMessage({
  children,
  actions = true,
}: {
  children: ReactNode;
  actions?: boolean;
}) {
  return (
    <Message>
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        {children}
        {actions ? <MessageActions /> : null}
      </MessageContent>
    </Message>
  );
}

// Code lines are positional (line N is always line N), so the index is a
// stable key.
function PythonBlock({ code }: { code: string }) {
  const lines = useHighlightedCode(code, "python");

  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle className="uppercase">python</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function Composer({
  value,
  onValueChange,
  onSend,
  busy = false,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSend: () => void;
  busy?: boolean;
}) {
  return (
    <form
      className="mx-auto flex w-full max-w-[714px] flex-col gap-1.5 px-4 pb-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <div className="flex flex-col rounded-2xl bg-surface shadow-surface">
        <textarea
          aria-label="Message"
          placeholder="What do you want to know?"
          rows={2}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSend();
            }
          }}
          className="field-sizing-content max-h-40 min-h-14 resize-none bg-transparent px-3 pt-3 pb-2 text-sm outline-none placeholder:text-field-placeholder"
        />
        <div className="flex items-center justify-between px-3 pt-2 pb-3">
          <Button
            type="button"
            size="icon"
            variant="tertiary"
            aria-label="Attach a file"
          >
            <PaperclipIcon />
          </Button>
          <Button
            type="submit"
            size="icon"
            aria-label={busy ? "Stop" : "Send"}
            disabled={!busy && value.trim().length === 0}
          >
            {busy ? <SquareIcon className="fill-current" /> : <ArrowUpIcon />}
          </Button>
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        AI can make mistakes. Check important info.
      </p>
    </form>
  );
}

// ── Full chat ────────────────────────────────────────────────────────────────

function UploadedFiles() {
  return (
    <AttachmentGroup className="justify-end">
      <Attachment size="sm">
        <AttachmentMedia tone="danger">
          <FileTextIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>q3-report.pdf</AttachmentTitle>
          <AttachmentDescription>PDF document · 2.3 MB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment size="sm">
        <AttachmentMedia tone="success">
          <FileSpreadsheetIcon />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>q3-channel-performance.xlsx</AttachmentTitle>
          <AttachmentDescription>Spreadsheet · 90 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
    </AttachmentGroup>
  );
}

function WorkTrace() {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceTitle>Worked for</TraceTitle>
          <TraceDescription>8s</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          <TraceLine>
            <TraceIcon>
              <FileTextIcon />
            </TraceIcon>
            <TraceTitle>Read q3-report.pdf</TraceTitle>
            <TraceDescription>14 pages</TraceDescription>
          </TraceLine>
          <TraceLine>
            <TraceIcon>
              <TableIcon />
            </TraceIcon>
            <TraceTitle>Parsed q3-channel-performance.xlsx</TraceTitle>
            <TraceDescription>6 channels</TraceDescription>
          </TraceLine>
          <TraceLine>
            <TraceIcon>
              <TerminalIcon />
            </TraceIcon>
            <TraceTitle>Ran the chart script</TraceTitle>
          </TraceLine>
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function MetricQuestion() {
  const [metric, setMetric] = useState<string | null>(null);

  if (metric) {
    return (
      <Marker>
        <MarkerIcon>
          <CheckIcon />
        </MarkerIcon>
        <MarkerContent>Chart metric: {metric}</MarkerContent>
      </Marker>
    );
  }

  return (
    <Questionnaire
      className="max-w-100"
      onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("metric");
        setMetric(typeof value === "string" ? value : "Revenue");
      }}
    >
      <QuestionnaireItem name="metric">
        <QuestionnaireTitle>
          Which metric should the bars show?
        </QuestionnaireTitle>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="Revenue">
            Revenue
            <QuestionnaireChoiceDescription>
              Net of refunds, in USD
            </QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
          <QuestionnaireChoice value="Signups">
            Signups
            <QuestionnaireChoiceDescription>
              New accounts created
            </QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
          <QuestionnaireChoice value="Customer acquisition cost">
            Customer acquisition cost
            <QuestionnaireChoiceDescription>
              Spend divided by new customers
            </QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireProgress />
        <QuestionnaireSkip />
        <QuestionnaireSubmit>Continue</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

const TURNS: readonly { id: string; node: ReactNode }[] = [
  {
    id: "today",
    node: (
      <Marker variant="separator">
        <MarkerContent>Today</MarkerContent>
      </Marker>
    ),
  },
  {
    id: "ask",
    node: (
      <UserMessage attachments={<UploadedFiles />}>
        Here are our Q3 numbers. Can you summarize them and write a script for a
        channel chart?
      </UserMessage>
    ),
  },
  {
    id: "answer",
    node: (
      <AssistantMessage>
        <WorkTrace />
        <p>
          Q3 revenue grew <strong>18%</strong> quarter over quarter to $2.4M,
          driven mostly by paid search and partner referrals.
        </p>
        <ul className="flex list-disc flex-col gap-1.5 ps-5 marker:text-muted-foreground/60">
          <li>Paid search: $910K, up 31%</li>
          <li>Partner referrals: $640K, up 22%</li>
          <li>Organic: $520K, flat; email declined 9%</li>
        </ul>
        <p>This script charts revenue for every channel:</p>
        <PythonBlock code={CHART_SCRIPT} />
        <Attachment className="w-full max-w-90 border-transparent">
          <AttachmentMedia tone="primary">
            <FileTextIcon />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>q3-summary.md</AttachmentTitle>
            <AttachmentDescription>Text document · 3 KB</AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction aria-label="Download q3-summary.md">
              <DownloadIcon />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
      </AssistantMessage>
    ),
  },
  {
    id: "follow-up",
    node: (
      <UserMessage>Make it a bar chart of the top 3 channels only.</UserMessage>
    ),
  },
  {
    id: "model",
    node: (
      <Marker variant="separator">
        <MarkerIcon>
          <CpuIcon />
        </MarkerIcon>
        <MarkerContent>Switched to GPT-4o</MarkerContent>
      </Marker>
    ),
  },
  {
    id: "question",
    node: (
      <AssistantMessage actions={false}>
        <p>Sure. One question before I update the script:</p>
        <MetricQuestion />
      </AssistantMessage>
    ),
  },
];

function FullChatStory() {
  const [draft, setDraft] = useState("");

  return (
    <div className="flex h-dvh flex-col bg-background">
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller aria-label="Conversation" className="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="max-w-[714px] px-4 py-8">
              {TURNS.map((turn) => (
                <MessageScrollerItem key={turn.id} messageId={turn.id}>
                  {turn.node}
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <Composer
        value={draft}
        onValueChange={setDraft}
        onSend={() => setDraft("")}
      />
    </div>
  );
}

// ── Streaming ────────────────────────────────────────────────────────────────

type Turn =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; text: string; done: boolean };

const REPLY =
  "Stick-to-bottom keeps the view on the latest message while a reply streams in. Once you scroll up, new content arrives without pulling the view away from what you are reading, and the button below brings you back. Scroll back to the bottom and the view follows the reply again.";

const SEED: readonly Turn[] = [
  {
    id: "seed-1",
    role: "user",
    text: "How does auto-scroll work in chat UIs?",
  },
  {
    id: "seed-2",
    role: "assistant",
    text: "The view sticks to the bottom while a reply streams, unless you scroll away. Ask me something and scroll up while I answer.",
    done: true,
  },
];

function StreamingReply({ turn }: { turn: Turn & { role: "assistant" } }) {
  return (
    <Message>
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        {turn.text.length === 0 ? (
          <Trace>
            <TraceLine status="running">
              <TraceTitle>Thinking</TraceTitle>
            </TraceLine>
          </Trace>
        ) : (
          <p>{turn.text}</p>
        )}
        {turn.done ? (
          <MessageActions />
        ) : (
          <Spinner className="text-muted-foreground" />
        )}
      </MessageContent>
    </Message>
  );
}

// Brings back a reader who scrolled up when they send a message.
function ScrollOnSend({ count }: { count: number }) {
  const { scrollToEnd } = useMessageScroller();

  useEffect(() => {
    if (count > SEED.length) {
      scrollToEnd({ behavior: "smooth" });
    }
  }, [count, scrollToEnd]);

  return null;
}

function StreamingStory() {
  const [turns, setTurns] = useState<readonly Turn[]>(SEED);
  const [draft, setDraft] = useState("Explain stick-to-bottom scrolling");
  const last = turns.at(-1);
  const streaming = last?.role === "assistant" && !last.done;

  useEffect(() => {
    if (!streaming) {
      return;
    }
    const interval = setInterval(() => {
      setTurns((current) => {
        const tail = current.at(-1);
        if (tail?.role !== "assistant" || tail.done) {
          return current;
        }
        const words = tail.text ? tail.text.split(" ").length : 0;
        const all = REPLY.split(" ");
        const text = all.slice(0, words + 2).join(" ");
        return [
          ...current.slice(0, -1),
          { ...tail, text, done: words + 2 >= all.length },
        ];
      });
    }, 120);
    return () => clearInterval(interval);
  }, [streaming]);

  function send() {
    if (streaming) {
      setTurns((current) =>
        current.map((turn) =>
          turn.role === "assistant" ? { ...turn, done: true } : turn,
        ),
      );
      return;
    }
    const text = draft.trim();
    if (!text) {
      return;
    }
    const id = String(turns.length);
    setTurns((current) => [
      ...current,
      { id: `user-${id}`, role: "user", text },
      { id: `assistant-${id}`, role: "assistant", text: "", done: false },
    ]);
    setDraft("");
  }

  return (
    <div className="flex h-dvh flex-col bg-background">
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller className="flex-1">
          <MessageScrollerViewport
            aria-label="Conversation"
            aria-busy={streaming}
          >
            <MessageScrollerContent className="max-w-[714px] px-4 py-8">
              {turns.map((turn) => (
                <MessageScrollerItem
                  key={turn.id}
                  messageId={turn.id}
                  scrollAnchor={turn.role === "user"}
                >
                  {turn.role === "user" ? (
                    <UserMessage>{turn.text}</UserMessage>
                  ) : (
                    <StreamingReply turn={turn} />
                  )}
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
          <ScrollOnSend count={turns.length} />
        </MessageScroller>
      </MessageScrollerProvider>
      <Composer
        value={draft}
        onValueChange={setDraft}
        onSend={send}
        busy={streaming}
      />
    </div>
  );
}

// ── Scroll buttons ───────────────────────────────────────────────────────────

const QUESTIONS = [
  "What brings me back to the latest message?",
  "Does it work with markdown replies?",
  "What happens on a phone?",
  "Can I jump to the start?",
];

const ANSWERS = [
  "Scroll back to the bottom and the view follows new content again. A jump button does the same in one press.",
  "Yes. Any content can grow inside the conversation: markdown, code blocks, tool calls, and attachments.",
  "The same. Touch scrolling releases the view, and the button sits above the composer.",
  "Yes. The start button appears once you scroll away from the first message.",
];

function ScrollButtonsStory() {
  return (
    <div className="h-130 overflow-hidden rounded-2xl bg-background">
      <MessageScrollerProvider defaultScrollPosition="start">
        <MessageScroller>
          <MessageScrollerViewport aria-label="Conversation">
            <MessageScrollerContent className="px-4 py-8">
              {QUESTIONS.map((question, index) => (
                <MessageScrollerItem key={question} messageId={question}>
                  <div className="flex flex-col gap-8">
                    <UserMessage>{question}</UserMessage>
                    <AssistantMessage actions={false}>
                      <p>{ANSWERS[index]}</p>
                    </AssistantMessage>
                  </div>
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton direction="start" />
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A stick-to-bottom conversation view: top and bottom edges fade, and a jump button shows while you are scrolled away.",
  layout: "fullscreen",
  stories: [
    {
      name: "Full chat",
      description:
        "A conversation built from Message, Bubble, Trace, Code Block, Attachment, Marker, and Questionnaire.",
      render: FullChatStory,
    },
    {
      name: "Streaming",
      description:
        "Send a message and scroll up while the reply streams: the view stays put and the jump button appears.",
      render: StreamingStory,
    },
    {
      name: "Scroll buttons",
      description: "Jump buttons for both ends.",
      layout: "padded",
      render: ScrollButtonsStory,
    },
  ],
};

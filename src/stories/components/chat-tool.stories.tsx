import { CalendarClockIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ChatTool,
  ChatToolApproval,
  ChatToolApprove,
  ChatToolArgs,
  ChatToolCode,
  ChatToolContent,
  ChatToolError,
  ChatToolGroup,
  ChatToolGroupContent,
  ChatToolGroupTrigger,
  ChatToolLabel,
  ChatToolMeta,
  ChatToolName,
  ChatToolReject,
  ChatToolResult,
  type ChatToolState,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { CodeBlockContent, CodeBlockLine } from "@/components/ui/code-block";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";
import { toast } from "@/components/ui/toast";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

// An assistant turn, like the HeroUI demos: avatar on top, tool cards in the
// body column.
function AssistantTurn({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <Message>
        <MessageAvatar>AI</MessageAvatar>
        <MessageContent>{children}</MessageContent>
      </Message>
    </div>
  );
}

// Tool inputs and outputs are pretty-printed JSON.
function json(value: unknown) {
  return JSON.stringify(value, null, 2);
}

// Highlighted JSON in the compact tool code block. Code lines are positional
// (line N is always line N and never moves), so the index is a stable key.
function ToolCode({ code }: { code: string }) {
  const lines = useHighlightedCode(code, "json");

  return (
    <ChatToolCode>
      <CodeBlockContent>
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </ChatToolCode>
  );
}

// A finished call with nothing to show: no content, so it can't open.
function UsedTool({ name }: { name: string }) {
  return (
    <ChatTool state="output-available">
      <ChatToolTrigger>
        <ChatToolStatusIcon />
        Used tool: <ChatToolName>{name}</ChatToolName>
      </ChatToolTrigger>
    </ChatTool>
  );
}

function WeatherTool() {
  return (
    <ChatTool state="output-available">
      <ChatToolTrigger>
        <ChatToolStatusIcon />
        Used tool: <ChatToolName>getWeather</ChatToolName>
      </ChatToolTrigger>
      <ChatToolContent>
        <ChatToolArgs>
          <ToolCode code='{"city":"Paris"}' />
        </ChatToolArgs>
        <ChatToolResult>
          <ToolCode code={json({ summary: "18°C, partly cloudy" })} />
        </ChatToolResult>
      </ChatToolContent>
    </ChatTool>
  );
}

function UsageStory() {
  return (
    <AssistantTurn>
      <p>Completed tool call with JSON args and result.</p>
      <WeatherTool />
    </AssistantTurn>
  );
}

function GroupedStory() {
  return (
    <AssistantTurn>
      <ChatToolGroup>
        <ChatToolGroupTrigger>2 tool calls</ChatToolGroupTrigger>
        <ChatToolGroupContent>
          <UsedTool name="searchDocs" />
          <UsedTool name="fetchPage" />
        </ChatToolGroupContent>
      </ChatToolGroup>
    </AssistantTurn>
  );
}

const SEARCH_ARGS = '{"query":"HeroUI Pro chat tool","limit":5}';
const SEARCH_RESULT = {
  results: [
    { title: "Chat Tool", url: "/docs/react/components/chat-tool" },
    { title: "Code Block", url: "/docs/react/components/code-block" },
  ],
};
// Ticks of 50ms: the input streams one character per tick, then the tool
// runs for 1.2s before the result arrives.
const RUN_TICKS = 24;

function StreamingTool() {
  const [tick, setTick] = useState(0);
  const done = SEARCH_ARGS.length + RUN_TICKS;

  useEffect(() => {
    if (tick >= done) {
      return;
    }

    const timeout = setTimeout(() => setTick(tick + 1), 50);
    return () => clearTimeout(timeout);
  }, [tick, done]);

  let state: ChatToolState = "output-available";
  if (tick < SEARCH_ARGS.length) {
    state = "input-streaming";
  } else if (tick < done) {
    state = "input-available";
  }

  const args = SEARCH_ARGS.slice(0, tick);

  // The card can open once the first characters of the input arrive.
  return (
    <ChatTool defaultOpen state={state}>
      <ChatToolTrigger>
        <ChatToolStatusIcon />
        {state === "output-available" ? "Used tool: " : "Running tool: "}
        <ChatToolName>searchDocs</ChatToolName>
      </ChatToolTrigger>
      {args ? (
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code={args} />
          </ChatToolArgs>
          {state === "output-available" ? (
            <ChatToolResult>
              <ToolCode code={json(SEARCH_RESULT)} />
            </ChatToolResult>
          ) : null}
        </ChatToolContent>
      ) : null}
    </ChatTool>
  );
}

function StreamingStory() {
  const [run, setRun] = useState(0);

  return (
    <AssistantTurn>
      <StreamingTool key={run} />
      <Button
        variant="tertiary"
        size="xs"
        className="self-end"
        onClick={() => setRun(run + 1)}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </AssistantTurn>
  );
}

function ErrorStateStory() {
  return (
    <AssistantTurn>
      <ChatTool defaultOpen state="output-error">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Failed tool: <ChatToolName>fetchPage</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code='{"url":"https://example.com"}' />
          </ChatToolArgs>
          <ChatToolError>Request timed out after 30s</ChatToolError>
        </ChatToolContent>
      </ChatTool>
    </AssistantTurn>
  );
}

const EMAIL_ARGS = '{"to":"team@acme.com","subject":"Launch update"}';

type Decision = "pending" | "sending" | "sent" | "rejected";

const decisionTool: Record<Decision, { state: ChatToolState; prefix: string }> =
  {
    pending: { state: "requires-action", prefix: "Approval needed: " },
    sending: { state: "input-available", prefix: "Running tool: " },
    sent: { state: "output-available", prefix: "Used tool: " },
    rejected: { state: "output-error", prefix: "Rejected tool: " },
  };

function ApprovalStory() {
  const [decision, setDecision] = useState<Decision>("pending");

  useEffect(() => {
    if (decision !== "sending") {
      return;
    }

    const timeout = setTimeout(() => setDecision("sent"), 1500);
    return () => clearTimeout(timeout);
  }, [decision]);

  // ChatToolApproval only renders in the `requires-action` state, so the
  // buttons go away as soon as the decision moves the call on.
  return (
    <AssistantTurn>
      <ChatTool defaultOpen state={decisionTool[decision].state}>
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          {decisionTool[decision].prefix}
          <ChatToolName>sendEmail</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code={EMAIL_ARGS} />
          </ChatToolArgs>
          {decision === "sent" ? (
            <ChatToolResult>
              <ToolCode
                code={json({
                  id: "msg_8f2c41",
                  status: "delivered",
                  recipients: 14,
                })}
              />
            </ChatToolResult>
          ) : null}
          {decision === "rejected" ? (
            <ChatToolError>You rejected this action.</ChatToolError>
          ) : null}
          <ChatToolApproval>
            <ChatToolReject onClick={() => setDecision("rejected")}>
              Reject
            </ChatToolReject>
            <ChatToolApprove onClick={() => setDecision("sending")}>
              Approve
            </ChatToolApprove>
          </ChatToolApproval>
        </ChatToolContent>
      </ChatTool>
      {decision === "sent" || decision === "rejected" ? (
        <Button
          variant="tertiary"
          size="xs"
          className="self-end"
          onClick={() => setDecision("pending")}
        >
          <RotateCcwIcon />
          Reset
        </Button>
      ) : null}
    </AssistantTurn>
  );
}

function LabeledSectionsStory() {
  return (
    <AssistantTurn>
      <ChatTool state="output-available">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Used tool: <strong>getWeather</strong>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ChatToolLabel>Parameters</ChatToolLabel>
            <ToolCode code={json({ city: "Paris" })} />
          </ChatToolArgs>
          <ChatToolResult>
            <ChatToolLabel>Result</ChatToolLabel>
            <ToolCode code={json({ summary: "18°C, partly cloudy" })} />
          </ChatToolResult>
        </ChatToolContent>
      </ChatTool>
    </AssistantTurn>
  );
}

// Custom icon, an error with a label, a custom approval row, and the call id.
function CustomSlotsStory() {
  return (
    <AssistantTurn>
      <ChatTool defaultOpen state="requires-action">
        <ChatToolTrigger>
          <ChatToolStatusIcon>
            <CalendarClockIcon />
          </ChatToolStatusIcon>
          <span>
            Wants to book <strong>Design review</strong> for Thursday
          </span>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ChatToolLabel>Parameters</ChatToolLabel>
            <ToolCode
              code={json({
                title: "Design review",
                start: "2026-12-17T15:00:00Z",
                durationMinutes: 45,
                attendees: ["maya@acme.com", "lee@acme.com"],
              })}
            />
          </ChatToolArgs>
          <ChatToolError>
            <ChatToolLabel>Conflict</ChatToolLabel>
            Lee already has “1:1 with Sam” at 15:00.
          </ChatToolError>
          <ChatToolApproval>
            <ChatToolReject variant="ghost">Not now</ChatToolReject>
            <ChatToolReject>Pick another time</ChatToolReject>
            <ChatToolApprove>Book anyway</ChatToolApprove>
          </ChatToolApproval>
          <ChatToolMeta>call_01JF8Q4ZK7M2T9</ChatToolMeta>
        </ChatToolContent>
      </ChatTool>
    </AssistantTurn>
  );
}

function StatesStory() {
  return (
    <AssistantTurn>
      <ChatTool state="input-streaming">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Running tool: <ChatToolName>queryDatabase</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code='{"sql":"select plan, count(*) from' />
          </ChatToolArgs>
        </ChatToolContent>
      </ChatTool>
      <ChatTool state="input-available">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Running tool: <ChatToolName>generateImage</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode
              code={json({
                prompt: "Isometric dashboard illustration",
                size: "1024x1024",
              })}
            />
          </ChatToolArgs>
        </ChatToolContent>
      </ChatTool>
      <ChatTool state="output-available">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Used tool: <ChatToolName>readFile</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code={json({ path: "src/app/pricing/page.tsx" })} />
          </ChatToolArgs>
          <ChatToolResult>
            <ToolCode code="export default function PricingPage() { … }" />
          </ChatToolResult>
          <ChatToolMeta>call_7Hq2LmN4</ChatToolMeta>
        </ChatToolContent>
      </ChatTool>
      <ChatTool state="output-error">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Failed tool: <ChatToolName>chargeCustomer</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code={json({ customerId: "cus_R2x9", amount: 4900 })} />
          </ChatToolArgs>
          <ChatToolError>Card declined: insufficient funds.</ChatToolError>
        </ChatToolContent>
      </ChatTool>
      <ChatTool state="requires-action">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Approval needed: <ChatToolName>deleteProject</ChatToolName>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs>
            <ToolCode code={json({ projectId: "prj_staging" })} />
          </ChatToolArgs>
          <ChatToolApproval>
            <ChatToolReject
              onClick={() => toast.add({ title: "Kept prj_staging" })}
            >
              Keep project
            </ChatToolReject>
            <ChatToolApprove
              onClick={() =>
                toast.add({ title: "Project deleted", type: "success" })
              }
            >
              Delete
            </ChatToolApprove>
          </ChatToolApproval>
        </ChatToolContent>
      </ChatTool>
    </AssistantTurn>
  );
}

function RunningGroupStory() {
  return (
    <AssistantTurn>
      <p>Researching churn drivers for the Q4 report.</p>
      <ChatToolGroup active defaultOpen>
        <ChatToolGroupTrigger>Running 3 tool calls</ChatToolGroupTrigger>
        <ChatToolGroupContent>
          <UsedTool name="queryDatabase" />
          <UsedTool name="searchDocs" />
          <ChatTool defaultOpen state="input-streaming">
            <ChatToolTrigger>
              <ChatToolStatusIcon />
              Running tool: <ChatToolName>summarize</ChatToolName>
            </ChatToolTrigger>
            <ChatToolContent>
              <ChatToolArgs>
                <ToolCode
                  code={'{\n  "source": "churn_interviews.csv",\n  "focus": "'}
                />
              </ChatToolArgs>
            </ChatToolContent>
          </ChatTool>
        </ChatToolGroupContent>
      </ChatToolGroup>
    </AssistantTurn>
  );
}

export const stories: StoryFile = {
  description:
    "Collapsible tool-call cards for inputs, outputs, errors, approvals, and grouped tool activity. Compose ChatToolTrigger and ChatToolContent with the section parts; the root's `state` drives the icon, colors, shimmer, and approval row.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description:
        "A completed call: ChatToolArgs and ChatToolResult inside ChatToolContent. Open it to see the input and result.",
      render: UsageStory,
    },
    {
      name: "Grouped",
      description:
        "ChatToolGroup collects consecutive tool calls. A call without ChatToolContent can't open.",
      render: GroupedStory,
    },
    {
      name: "Streaming",
      description:
        "The input streams in as partial JSON, the tool runs, then the result arrives. The label shimmers until it's done.",
      render: StreamingStory,
    },
    {
      name: "Error state",
      description: "A failed call shows its ChatToolError under the input.",
      render: ErrorStateStory,
    },
    {
      name: "Approval",
      description:
        "A call that needs confirmation. ChatToolApproval shows only in the `requires-action` state; approve to run it, or reject it.",
      render: ApprovalStory,
    },
    {
      name: "Labeled sections",
      description:
        "ChatToolLabel above each section, and any inline markup in the trigger.",
      render: LabeledSectionsStory,
    },
    {
      name: "Custom slots",
      description:
        "A custom status icon and label, a labeled error, custom actions, and the call id.",
      render: CustomSlotsStory,
    },
    {
      name: "States",
      description: "Streaming, running, complete, error, and approval.",
      render: StatesStory,
    },
    {
      name: "Running group",
      description: "An active group shimmers while its tools run.",
      render: RunningGroupStory,
    },
  ],
};

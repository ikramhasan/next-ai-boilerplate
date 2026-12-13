import { CalendarClockIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  ChatTool,
  ChatToolApproval,
  ChatToolApprovalActions,
  ChatToolApprove,
  ChatToolArgs,
  ChatToolContent,
  ChatToolError,
  ChatToolGroup,
  ChatToolGroupContent,
  ChatToolGroupTrigger,
  ChatToolMeta,
  ChatToolReject,
  ChatToolResult,
  type ChatToolState,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";
import { toast } from "@/components/ui/toast";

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

function UsageStory() {
  return (
    <AssistantTurn>
      <p>Completed tool call with JSON args and result.</p>
      <ChatTool
        state="output-available"
        toolName="getWeather"
        triggerPrefix="Used tool: "
        argsText='{"city":"Paris"}'
        output={{ summary: "18°C, partly cloudy" }}
      />
    </AssistantTurn>
  );
}

function GroupedStory() {
  return (
    <AssistantTurn>
      <ChatToolGroup>
        <ChatToolGroupTrigger>2 tool calls</ChatToolGroupTrigger>
        <ChatToolGroupContent>
          <ChatTool
            state="output-available"
            toolName="searchDocs"
            triggerPrefix="Used tool: "
          />
          <ChatTool
            state="output-available"
            toolName="fetchPage"
            triggerPrefix="Used tool: "
          />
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

  return (
    <ChatTool
      defaultOpen
      state={state}
      toolName="searchDocs"
      triggerPrefix={
        state === "output-available" ? "Used tool: " : "Running tool: "
      }
      argsText={SEARCH_ARGS.slice(0, tick)}
      output={state === "output-available" ? SEARCH_RESULT : undefined}
    />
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
      <ChatTool
        defaultOpen
        state="output-error"
        toolName="fetchPage"
        triggerPrefix="Failed tool: "
        argsText='{"url":"https://example.com"}'
        errorText="Request timed out after 30s"
      />
    </AssistantTurn>
  );
}

const EMAIL_ARGS = '{"to":"team@acme.com","subject":"Launch update"}';

function ApprovalStory() {
  const [decision, setDecision] = useState<
    "pending" | "sending" | "sent" | "rejected"
  >("pending");

  useEffect(() => {
    if (decision !== "sending") {
      return;
    }

    const timeout = setTimeout(() => setDecision("sent"), 1500);
    return () => clearTimeout(timeout);
  }, [decision]);

  const tool: Record<
    typeof decision,
    { state: ChatToolState; prefix: string }
  > = {
    pending: { state: "requires-action", prefix: "Approval needed: " },
    sending: { state: "input-available", prefix: "Running tool: " },
    sent: { state: "output-available", prefix: "Used tool: " },
    rejected: { state: "output-error", prefix: "Rejected tool: " },
  };

  return (
    <AssistantTurn>
      <ChatTool
        defaultOpen
        state={tool[decision].state}
        toolName="sendEmail"
        triggerPrefix={tool[decision].prefix}
        argsText={EMAIL_ARGS}
        output={
          decision === "sent"
            ? { id: "msg_8f2c41", status: "delivered", recipients: 14 }
            : undefined
        }
        errorText={
          decision === "rejected" ? "You rejected this action." : undefined
        }
        onApprove={() => setDecision("sending")}
        onReject={() => setDecision("rejected")}
      />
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

function ComposableStory() {
  return (
    <AssistantTurn>
      <ChatTool state="output-available" toolName="getWeather">
        <ChatToolTrigger>
          <ChatToolStatusIcon />
          Used tool: <strong>getWeather</strong>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs input={{ city: "Paris" }} label="Parameters" />
          <ChatToolResult
            label="Result"
            value={{ summary: "18°C, partly cloudy" }}
          />
        </ChatToolContent>
      </ChatTool>
    </AssistantTurn>
  );
}

// Custom icon, an error with a label, a custom approval row, and the call id.
function CustomSlotsStory() {
  return (
    <AssistantTurn>
      <ChatTool defaultOpen state="requires-action" toolName="scheduleMeeting">
        <ChatToolTrigger>
          <ChatToolStatusIcon>
            <CalendarClockIcon />
          </ChatToolStatusIcon>
          <span>
            Wants to book <strong>Design review</strong> for Thursday
          </span>
        </ChatToolTrigger>
        <ChatToolContent>
          <ChatToolArgs
            label="Parameters"
            input={{
              title: "Design review",
              start: "2026-12-17T15:00:00Z",
              durationMinutes: 45,
              attendees: ["maya@acme.com", "lee@acme.com"],
            }}
          />
          <ChatToolError label="Conflict">
            Lee already has “1:1 with Sam” at 15:00.
          </ChatToolError>
          <ChatToolApproval>
            <ChatToolApprovalActions>
              <ChatToolReject variant="ghost">Not now</ChatToolReject>
              <ChatToolReject>Pick another time</ChatToolReject>
              <ChatToolApprove>Book anyway</ChatToolApprove>
            </ChatToolApprovalActions>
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
      <ChatTool
        state="input-streaming"
        toolName="queryDatabase"
        triggerPrefix="Running tool: "
        argsText='{"sql":"select plan, count(*) from'
      />
      <ChatTool
        state="input-available"
        toolName="generateImage"
        triggerPrefix="Running tool: "
        input={{
          prompt: "Isometric dashboard illustration",
          size: "1024x1024",
        }}
      />
      <ChatTool
        state="output-available"
        toolName="readFile"
        triggerPrefix="Used tool: "
        input={{ path: "src/app/pricing/page.tsx" }}
        output="export default function PricingPage() { … }"
        toolCallId="call_7Hq2LmN4"
      />
      <ChatTool
        state="output-error"
        toolName="chargeCustomer"
        triggerPrefix="Failed tool: "
        input={{ customerId: "cus_R2x9", amount: 4900 }}
        errorText="Card declined: insufficient funds."
      />
      <ChatTool
        state="requires-action"
        toolName="deleteProject"
        triggerPrefix="Approval needed: "
        input={{ projectId: "prj_staging" }}
        onApprove={() =>
          toast.add({ title: "Project deleted", type: "success" })
        }
        onReject={() => toast.add({ title: "Kept prj_staging" })}
        rejectLabel="Keep project"
        approveLabel="Delete"
      />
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
          <ChatTool
            state="output-available"
            toolName="queryDatabase"
            triggerPrefix="Used tool: "
          />
          <ChatTool
            state="output-available"
            toolName="searchDocs"
            triggerPrefix="Used tool: "
          />
          <ChatTool
            defaultOpen
            state="input-streaming"
            toolName="summarize"
            triggerPrefix="Running tool: "
            argsText={'{\n  "source": "churn_interviews.csv",\n  "focus": "'}
          />
        </ChatToolGroupContent>
      </ChatToolGroup>
    </AssistantTurn>
  );
}

export const stories: StoryFile = {
  description:
    "Collapsible tool-call cards for inputs, outputs, errors, approvals, and grouped tool activity.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "A completed call. Open it to see the input and result.",
      render: UsageStory,
    },
    {
      name: "Grouped",
      description: "ChatToolGroup collects consecutive tool calls.",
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
      description: "A failed call shows its error under the input.",
      render: ErrorStateStory,
    },
    {
      name: "Approval",
      description:
        "A call that needs confirmation. Approve it to run it, or reject it.",
      render: ApprovalStory,
    },
    {
      name: "Composable",
      description: "Slots for a custom trigger and content layout.",
      render: ComposableStory,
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

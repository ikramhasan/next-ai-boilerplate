import { RefreshCwIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  MessageUsage,
  MessageUsageContent,
  type MessageUsageData,
  MessageUsageSummary,
  MessageUsageTrigger,
} from "@/components/ui/message-usage";

const TYPICAL: MessageUsageData = {
  model: "Claude Sonnet 4.5",
  inputTokens: 1204,
  cacheReadTokens: 18_432,
  cacheWriteTokens: 0,
  outputTokens: 612,
  reasoningTokens: 240,
  cost: 0.0142,
  durationMs: 6820,
  timeToFirstTokenMs: 940,
  modelCalls: 2,
  toolCalls: 1,
};

function Turn({
  text,
  usage,
  footer,
}: {
  text: string;
  usage: MessageUsageData;
  footer?: ReactNode;
}) {
  return (
    <Message className="max-w-xl">
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        <p>{text}</p>
        <MessageFooter>
          <ChatMessageActions>
            <ChatMessageCopyAction value={text} />
            <ChatMessageAction aria-label="Regenerate">
              <RefreshCwIcon />
            </ChatMessageAction>
            {footer}
            <MessageUsage usage={usage}>
              <MessageUsageTrigger />
              <MessageUsageContent />
            </MessageUsage>
          </ChatMessageActions>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}

function UsageStory() {
  return (
    <Turn
      text="Your refund was issued on 12 December and should reach your card within 5 business days."
      usage={TYPICAL}
    />
  );
}

function OpenStory() {
  return (
    <div className="flex min-h-96 w-full items-end">
      <Message className="max-w-xl">
        <MessageAvatar>AI</MessageAvatar>
        <MessageContent>
          <p>The popover opens above the footer, aligned to the trigger.</p>
          <MessageFooter>
            <ChatMessageActions>
              <MessageUsage usage={TYPICAL} defaultOpen>
                <MessageUsageTrigger />
                <MessageUsageContent />
              </MessageUsage>
            </ChatMessageActions>
          </MessageFooter>
        </MessageContent>
      </Message>
    </div>
  );
}

const FALLBACK: MessageUsageData = {
  model: "Claude Haiku 4.5",
  requestedModel: "Claude Opus 4.5",
  inputTokens: 2310,
  outputTokens: 418,
  cost: 0.0045,
  durationMs: 2140,
  timeToFirstTokenMs: 380,
  modelCalls: 2,
  toolCalls: 0,
};

const UNKNOWN_PRICE: MessageUsageData = {
  model: "llama-3.3-70b-instruct (self-hosted)",
  inputTokens: 842,
  outputTokens: 1290,
  cost: null,
  durationMs: 11_400,
  timeToFirstTokenMs: 1620,
  modelCalls: 1,
  toolCalls: 0,
};

const MINIMAL: MessageUsageData = {
  inputTokens: 12,
  outputTokens: 1,
};

function VariantsStory() {
  return (
    <div className="flex w-full flex-col gap-2">
      <Turn
        text="Answered by a different model than the one you picked (it declined first)."
        usage={FALLBACK}
      />
      <Turn
        text="A self-hosted model with no price: the summary shows tokens only and the popover says “Price unavailable”."
        usage={UNKNOWN_PRICE}
      />
      <Turn
        text="Only token counts known: rows without data are left out, and 1 token is singular."
        usage={MINIMAL}
      />
    </div>
  );
}

function SummaryStory() {
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
      {[TYPICAL, FALLBACK, UNKNOWN_PRICE, MINIMAL].map((usage) => (
        <MessageUsage key={usage.model ?? "minimal"} usage={usage}>
          <MessageUsageSummary />
        </MessageUsage>
      ))}
    </div>
  );
}

// Output tokens tick up while the reply streams; the trigger keeps a stable
// layout because the figures are tabular.
function StreamingStory() {
  const [tokens, setTokens] = useState(0);
  const done = tokens >= 1480;

  useEffect(() => {
    if (done) {
      return;
    }
    const timer = setTimeout(() => setTokens((value) => value + 37), 60);
    return () => clearTimeout(timer);
  }, [done]);

  return (
    <Turn
      text={
        done ? "Done. Open the usage to see the final numbers." : "Streaming…"
      }
      usage={{
        model: "Claude Sonnet 4.5",
        inputTokens: 3200,
        outputTokens: tokens,
        cost: (3200 * 3 + tokens * 15) / 1_000_000,
        durationMs: tokens * 4,
        timeToFirstTokenMs: 720,
        modelCalls: 1,
        toolCalls: 0,
      }}
    />
  );
}

const WORST: MessageUsageData = {
  model:
    "anthropic.claude-sonnet-4-5-20250929-v1:0 (us-east-1 cross-region inference profile)",
  requestedModel: "通义千问-Max 2026 预览版",
  inputTokens: 1_284_391_022,
  cacheReadTokens: 0,
  cacheWriteTokens: 999_999,
  outputTokens: 0,
  reasoningTokens: 0,
  cost: 18_420.5,
  durationMs: 3_725_000,
  timeToFirstTokenMs: 0,
  modelCalls: 1284,
  toolCalls: 0,
};

const TINY: MessageUsageData = {
  model: "gpt-4.1-nano",
  inputTokens: 3,
  outputTokens: 1,
  cost: 0.000_000_8,
  durationMs: 84,
  timeToFirstTokenMs: 61,
  modelCalls: 1,
  toolCalls: 0,
};

function WorstCaseStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="w-full max-w-xs rounded-2xl border border-dashed border-border p-2">
        <Turn
          text="Narrow container, enormous numbers, a long model id and a non-Latin requested model."
          usage={WORST}
        />
      </div>
      <Turn text="Sub-cent cost and a 3-token turn: “<$0.0001”." usage={TINY} />
      <div className="flex min-h-96 items-end">
        <Message className="max-w-xl">
          <MessageAvatar>AI</MessageAvatar>
          <MessageContent>
            <p>Open, with the worst-case data.</p>
            <MessageFooter>
              <ChatMessageActions>
                <MessageUsage usage={WORST} defaultOpen>
                  <MessageUsageTrigger />
                  <MessageUsageContent />
                </MessageUsage>
              </ChatMessageActions>
            </MessageFooter>
          </MessageContent>
        </Message>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A quiet footer action with the turn's token, cost and timing numbers. From `md` the trigger shows a compact summary (“1.2K tokens · $0.0042”); the popover lists every known figure in tabular, right-aligned rows. Rows without data are left out; unknown cost reads “Price unavailable”.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description:
        "Beside copy and regenerate. Narrow screens show the icon only.",
      render: UsageStory,
    },
    {
      name: "Open",
      description: "The popover with every field filled in.",
      render: OpenStory,
    },
    {
      name: "Variants",
      description:
        "A fallback model, an unknown price, and a turn with only token counts.",
      render: VariantsStory,
    },
    {
      name: "Summary",
      description: "MessageUsageSummary on its own, for custom triggers.",
      render: SummaryStory,
    },
    {
      name: "Streaming",
      description: "The numbers update while the reply streams.",
      render: StreamingStory,
    },
    {
      name: "Worst case",
      description:
        "A long model id, a billion tokens, zeros, a five-figure cost, an hour-long turn, a sub-cent cost, and a 320px container.",
      render: WorstCaseStory,
    },
  ],
};

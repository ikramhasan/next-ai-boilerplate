import { ArrowRightLeftIcon, RefreshCwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { BranchNavigator } from "@/components/ui/branch-navigator";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  ChatError,
  ChatErrorAction,
  ChatErrorActions,
  ChatErrorDescription,
  ChatErrorDetail,
  ChatErrorDetails,
  ChatErrorHeader,
  ChatErrorIcon,
  ChatErrorRetry,
  ChatErrorTitle,
} from "@/components/ui/chat-error";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  ChatNotice,
  ChatNoticeAction,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import {
  ChatTool,
  ChatToolArgs,
  ChatToolCode,
  ChatToolContent,
  ChatToolName,
  ChatToolResult,
  ChatToolStatusIcon,
  ChatToolTrigger,
} from "@/components/ui/chat-tool";
import { CodeBlockContent } from "@/components/ui/code-block";
import { ConnectionStatus } from "@/components/ui/connection-status";
import { ContextMeter } from "@/components/ui/context-meter";
import { Markdown } from "@/components/ui/markdown";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import {
  MessageAttachmentFile,
  MessageAttachmentFiles,
  MessageAttachments,
} from "@/components/ui/message-attachment";
import {
  MessageUsage,
  MessageUsageContent,
  type MessageUsageData,
  MessageUsageTrigger,
} from "@/components/ui/message-usage";
import {
  Reasoning,
  ReasoningContent,
  ReasoningText,
  ReasoningTrigger,
} from "@/components/ui/reasoning";
import {
  type RunData,
  RunInspector,
  RunInspectorContent,
  RunInspectorSteps,
  RunInspectorTrigger,
} from "@/components/ui/run-inspector";

const VERSIONS = [
  `Revenue grew **18%** quarter on quarter, mostly from the Enterprise plan.

| Plan | Q2 | Q3 | Change |
| --- | --- | --- | --- |
| Pro | $412K | $441K | +7% |
| Enterprise | $608K | $763K | +25% |

The one weak spot is **churn on Pro**, which rose from 2.1% to 2.9%. The board deck attributes it to the price change in August.`,
  `Short version: **up 18%**, driven by Enterprise (+25%). Pro grew 7% but its churn rose to 2.9%, which the report ties to August's price change.`,
];

const USAGE: MessageUsageData[] = [
  {
    model: "Claude Sonnet 4.5",
    inputTokens: 3_204,
    cacheReadTokens: 41_380,
    cacheWriteTokens: 0,
    outputTokens: 412,
    reasoningTokens: 188,
    cost: 0.0241,
    durationMs: 8_420,
    timeToFirstTokenMs: 910,
    modelCalls: 2,
    toolCalls: 1,
  },
  {
    model: "Claude Haiku 4.5",
    requestedModel: "Claude Sonnet 4.5",
    inputTokens: 3_204,
    cacheReadTokens: 41_380,
    outputTokens: 96,
    cost: 0.0049,
    durationMs: 2_130,
    timeToFirstTokenMs: 410,
    modelCalls: 1,
    toolCalls: 0,
  },
];

const RUN: RunData = {
  model: "Claude Sonnet 4.5",
  durationMs: 8_420,
  totalTokens: 45_184,
  cost: 0.0241,
  steps: [
    {
      type: "model",
      id: "m1",
      model: "Claude Sonnet 4.5",
      status: "success",
      offsetMs: 0,
      durationMs: 2_900,
      timeToFirstTokenMs: 910,
      inputTokens: 1_602,
      cacheReadTokens: 20_690,
      outputTokens: 140,
      reasoningTokens: 188,
      cost: 0.0102,
      finishReason: "tool-calls",
    },
    {
      type: "tool",
      id: "t1",
      name: "readAttachment",
      status: "success",
      offsetMs: 2_950,
      durationMs: 640,
      input: { file: "Q3 board report.pdf", pages: "1-12" },
      output: { pages: 12, characters: 18_204 },
    },
    {
      type: "model",
      id: "m2",
      model: "Claude Sonnet 4.5",
      status: "success",
      offsetMs: 3_640,
      durationMs: 4_780,
      timeToFirstTokenMs: 520,
      inputTokens: 1_602,
      cacheReadTokens: 20_690,
      outputTokens: 272,
      cost: 0.0139,
      finishReason: "stop",
    },
  ],
};

function AssistantTurn() {
  const [version, setVersion] = useState(0);
  const text = VERSIONS[version] ?? "";
  const usage = USAGE[version] ?? {};

  return (
    <Message>
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        <Reasoning duration="4s">
          <ReasoningTrigger />
          <ReasoningContent>
            <ReasoningText>
              The user wants the quarter's headline numbers. I'll read the
              attached report, pull revenue by plan, and flag anything that
              moved the wrong way.
            </ReasoningText>
          </ReasoningContent>
        </Reasoning>
        <ChatTool state="output-available">
          <ChatToolTrigger>
            <ChatToolStatusIcon />
            Used tool: <ChatToolName>readAttachment</ChatToolName>
          </ChatToolTrigger>
          <ChatToolContent>
            <ChatToolArgs>
              <ChatToolCode>
                <CodeBlockContent>
                  {'{ "file": "Q3 board report.pdf", "pages": "1-12" }'}
                </CodeBlockContent>
              </ChatToolCode>
            </ChatToolArgs>
            <ChatToolResult>
              <ChatToolCode>
                <CodeBlockContent>
                  {'{ "pages": 12, "characters": 18204 }'}
                </CodeBlockContent>
              </ChatToolCode>
            </ChatToolResult>
          </ChatToolContent>
        </ChatTool>
        <Markdown>{text}</Markdown>
        {version === 1 ? (
          <ChatNotice>
            <ChatNoticeIcon>
              <ArrowRightLeftIcon />
            </ChatNoticeIcon>
            <ChatNoticeText>
              Answered by Claude Haiku 4.5 because Claude Sonnet 4.5 was
              overloaded.
            </ChatNoticeText>
          </ChatNotice>
        ) : null}
        <MessageFooter>
          <ChatMessageActions>
            <BranchNavigator
              index={version}
              count={VERSIONS.length}
              onIndexChange={setVersion}
            />
            <ChatMessageCopyAction value={text} />
            <ChatMessageAction aria-label="Regenerate">
              <RefreshCwIcon />
            </ChatMessageAction>
            <RunInspector>
              <RunInspectorTrigger />
              <RunInspectorContent>
                <RunInspectorSteps run={RUN} />
              </RunInspectorContent>
            </RunInspector>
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

function UserTurn({ children }: { children: string }) {
  return (
    <Message align="end">
      <MessageContent>
        <MessageAttachments>
          <MessageAttachmentFiles>
            <MessageAttachmentFile
              name="Q3 board report.pdf"
              type="application/pdf"
              size={2_413_002}
              href="#"
            />
          </MessageAttachmentFiles>
        </MessageAttachments>
        <Bubble align="end">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

function FailedTurn() {
  return (
    <Message>
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        <p>Comparing the churn numbers with Q2, the biggest change is</p>
        <ChatNotice>
          <ChatNoticeIcon>
            <SquareIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>The response stopped.</ChatNoticeText>
        </ChatNotice>
        <ChatError kind="network">
          <ChatErrorHeader>
            <ChatErrorIcon />
            <ChatErrorTitle />
            <ChatErrorDescription />
          </ChatErrorHeader>
          <ChatErrorActions>
            <ChatErrorRetry />
            <ChatErrorAction>Copy partial answer</ChatErrorAction>
          </ChatErrorActions>
          <ChatErrorDetails>
            <ChatErrorDetail label="Request">req_011CRv4aZ8Lm2</ChatErrorDetail>
            <ChatErrorDetail label="Code">stream_interrupted</ChatErrorDetail>
          </ChatErrorDetails>
        </ChatError>
      </MessageContent>
    </Message>
  );
}

function TurnStory() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <UserTurn>What changed in Q3? Keep it short.</UserTurn>
      <AssistantTurn />
      <ChatNotice align="center">
        <ChatNoticeText>Earlier messages were summarised</ChatNoticeText>
        <ChatNoticeAction>Show</ChatNoticeAction>
      </ChatNotice>
      <Bubble align="end" className="self-end">
        <BubbleContent>And churn by cohort?</BubbleContent>
      </Bubble>
      <FailedTurn />
      <div className="relative mt-12">
        <ConnectionStatus
          status="reconnecting"
          attempt={2}
          dismissAfter={null}
        />
        <div className="flex h-24 flex-col justify-between rounded-3xl bg-surface p-3 ps-4 text-sm text-muted-foreground shadow-surface">
          Ask a follow-up…
          <div className="flex justify-end">
            <ContextMeter used={45_184} limit={200_000} />
          </div>
        </div>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A whole exchange assembled from the kit: attachments on the user turn; reasoning, a tool call, markdown, the branch navigator, usage and run details on the assistant turn; a notice between turns; a failed turn with its error; and the composer with the connection pill and context meter.",
  layout: "padded",
  stories: [
    {
      name: "Turn",
      description:
        "Flip to version 2/2 to see a fallback notice and different usage.",
      render: TurnStory,
    },
  ],
};

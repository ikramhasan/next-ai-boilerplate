import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatError,
  ChatErrorAction,
  ChatErrorActions,
  ChatErrorDescription,
  ChatErrorDetail,
  ChatErrorDetails,
  ChatErrorHeader,
  ChatErrorIcon,
  type ChatErrorKind,
  ChatErrorRetry,
  ChatErrorTitle,
} from "@/components/ui/chat-error";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";

function Turn({ children }: { children: ReactNode }) {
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
    <Turn>
      <ChatError kind="generic">
        <ChatErrorHeader>
          <ChatErrorIcon />
          <ChatErrorTitle />
          <ChatErrorDescription />
        </ChatErrorHeader>
        <ChatErrorActions>
          <ChatErrorRetry />
        </ChatErrorActions>
        <ChatErrorDetails>
          <ChatErrorDetail label="Request">
            req_01JF8Q4ZK7M2T9WQ3B
          </ChatErrorDetail>
          <ChatErrorDetail label="Code">internal_error</ChatErrorDetail>
        </ChatErrorDetails>
      </ChatError>
    </Turn>
  );
}

const SECONDARY: Partial<Record<ChatErrorKind, string>> = {
  overloaded: "Use another model",
  refused: "Edit message",
  "context-length": "New chat",
  "spend-limit": "Raise limit",
};

const KINDS: ChatErrorKind[] = [
  "rate-limited",
  "overloaded",
  "refused",
  "context-length",
  "network",
  "spend-limit",
  "paused",
  "generic",
];

function KindsStory() {
  return (
    <Turn>
      <div className="flex flex-col gap-4">
        {KINDS.map((kind) => (
          <ChatError key={kind} kind={kind}>
            <ChatErrorHeader>
              <ChatErrorIcon />
              <ChatErrorTitle />
              <ChatErrorDescription />
            </ChatErrorHeader>
            <ChatErrorActions>
              {kind === "spend-limit" || kind === "context-length" ? null : (
                <ChatErrorRetry retryAfter={kind === "rate-limited" ? 30 : 0} />
              )}
              {SECONDARY[kind] ? (
                <ChatErrorAction
                  variant={
                    kind === "spend-limit" || kind === "context-length"
                      ? "tertiary"
                      : "ghost"
                  }
                >
                  {SECONDARY[kind]}
                </ChatErrorAction>
              ) : null}
            </ChatErrorActions>
          </ChatError>
        ))}
      </div>
    </Turn>
  );
}

// Rate limited: the countdown runs, the button enables at zero, retrying
// spins without changing the button's size, then fails again with a new wait.
function CountdownStory() {
  const [round, setRound] = useState(0);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!pending) {
      return;
    }
    const timer = setTimeout(() => {
      setPending(false);
      setRound((value) => value + 1);
    }, 1500);
    return () => clearTimeout(timer);
  }, [pending]);

  return (
    <Turn>
      <ChatError kind="rate-limited">
        <ChatErrorHeader>
          <ChatErrorIcon />
          <ChatErrorTitle />
          <ChatErrorDescription>
            {round === 0
              ? "You've hit the limit of 50 messages per hour. Wait a moment, then try again."
              : `Still limited (attempt ${round + 1}). Wait a moment, then try again.`}
          </ChatErrorDescription>
        </ChatErrorHeader>
        <ChatErrorActions>
          {/* A new key restarts the countdown for the next failure. */}
          <ChatErrorRetry
            key={round}
            retryAfter={5}
            pending={pending}
            onClick={() => setPending(true)}
          />
          <ChatErrorAction>Use another model</ChatErrorAction>
        </ChatErrorActions>
        <ChatErrorDetails>
          <ChatErrorDetail label="Status">
            429 Too Many Requests
          </ChatErrorDetail>
          <ChatErrorDetail label="Retry-After">5</ChatErrorDetail>
        </ChatErrorDetails>
      </ChatError>
    </Turn>
  );
}

function TonesStory() {
  return (
    <Turn>
      <div className="flex flex-col gap-4">
        <ChatError kind="generic" tone="warning">
          <ChatErrorHeader>
            <ChatErrorIcon />
            <ChatErrorTitle>Warning tone</ChatErrorTitle>
            <ChatErrorDescription>
              For recoverable problems the user can act on.
            </ChatErrorDescription>
          </ChatErrorHeader>
        </ChatError>
        <ChatError kind="generic" tone="danger">
          <ChatErrorHeader>
            <ChatErrorIcon />
            <ChatErrorTitle>Danger tone</ChatErrorTitle>
            <ChatErrorDescription>
              For failures: the turn could not be produced.
            </ChatErrorDescription>
          </ChatErrorHeader>
        </ChatError>
        <ChatError kind="network">
          <ChatErrorHeader>
            <ChatErrorTitle>Without an icon</ChatErrorTitle>
            <ChatErrorDescription>
              The actions line up with the text.
            </ChatErrorDescription>
          </ChatErrorHeader>
          <ChatErrorActions>
            <ChatErrorRetry />
          </ChatErrorActions>
        </ChatError>
      </div>
    </Turn>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="w-full max-w-xs rounded-2xl border border-dashed border-border p-2">
        <ChatError kind="refused">
          <ChatErrorHeader>
            <ChatErrorIcon />
            <ChatErrorTitle>
              Anthropic's claude-sonnet-4-5-20250929 declined to answer this
              request because it may violate the usage policy
            </ChatErrorTitle>
            <ChatErrorDescription>
              モデルはこのリクエストへの回答を拒否しました。言い換えるか、別のモデルをお試しください。
            </ChatErrorDescription>
          </ChatErrorHeader>
          <ChatErrorActions>
            <ChatErrorRetry retryAfter={128} />
            <ChatErrorAction>
              Wiederholen mit einem anderen Modell
            </ChatErrorAction>
            <ChatErrorAction>Edit</ChatErrorAction>
          </ChatErrorActions>
          <ChatErrorDetails defaultOpen>
            <ChatErrorDetail label="Request">
              req_011CRv3xG9Qwz7JkLmPqRsTuVwXyZaBcDeFgHiJkLmNoPq
            </ChatErrorDetail>
            <ChatErrorDetail label="Code">
              invalid_request_error.content_policy_violation.self_harm
            </ChatErrorDetail>
            <ChatErrorDetail label="Model">
              us.anthropic.claude-sonnet-4-5-20250929-v1:0
            </ChatErrorDetail>
          </ChatErrorDetails>
        </ChatError>
      </div>
      <Turn>
        <ChatError kind="generic">
          <ChatErrorHeader>
            <ChatErrorIcon />
            <ChatErrorTitle>!</ChatErrorTitle>
          </ChatErrorHeader>
        </ChatError>
      </Turn>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The block shown in place of, or under, a failed assistant turn. `kind` presets the icon, tone and copy for the failures the chat hits; every part takes children to override them. The retry button keeps one size through its countdown and pending states.",
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "A generic failure with retry and collapsed details.",
      render: UsageStory,
    },
    {
      name: "Kinds",
      description:
        "Rate limited, overloaded, refused, too long, network, spend limit, and generic.",
      render: KindsStory,
    },
    {
      name: "Countdown",
      description:
        "Retry unlocks when the countdown reaches zero; retrying spins without resizing, then a new failure restarts it.",
      render: CountdownStory,
    },
    {
      name: "Tones",
      description: "Warning and danger, and the layout without an icon.",
      render: TonesStory,
    },
    {
      name: "Worst case",
      description:
        "A long title, Japanese description, a three-digit countdown, a long German action, unbroken ids, a 320px container, and a one-character title.",
      render: WorstCaseStory,
    },
  ],
};

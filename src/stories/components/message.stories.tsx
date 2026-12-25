import {
  CopyIcon,
  RefreshCwIcon,
  SparklesIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import type * as React from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/ui/message";
import { Skeleton } from "@/components/ui/skeleton";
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
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";

const ACTIONS = [
  { label: "Copy", icon: CopyIcon },
  { label: "Good response", icon: ThumbsUpIcon },
  { label: "Bad response", icon: ThumbsDownIcon },
  { label: "Regenerate", icon: RefreshCwIcon },
] as const;

function MessageActions({
  actions = ACTIONS,
}: {
  actions?: readonly (typeof ACTIONS)[number][];
}) {
  return (
    <MessageFooter>
      {actions.map(({ label, icon: Icon }) => (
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

function UserMessage({ children }: { children: React.ReactNode }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

// The chat column: HeroUI caps it around 714px on the page background.
function Column({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-8 rounded-2xl bg-background px-4 py-8">
      {children}
    </div>
  );
}

const SOURCES = ["Tailwind – Blog", "Tailwind – Docs"];

export const stories: StoryFile = {
  description:
    "User and assistant message layouts. The assistant row has an avatar on top and an action row that brightens on hover.",
  layout: "padded",
  stories: [
    {
      name: "Default",
      render: () => (
        <Column>
          <UserMessage>
            Can you explain how compound components help AI chat UIs stay
            SDK-agnostic?
          </UserMessage>
          <Message>
            <MessageAvatar>AI</MessageAvatar>
            <MessageContent>
              <p>
                Compound components let you compose message layout explicitly
                while keeping state in your app layer.
              </p>
              <MessageActions />
            </MessageContent>
          </Message>
        </Column>
      ),
    },
    {
      name: "With markdown",
      render: () => (
        <Column>
          <UserMessage>How should I structure a settings page?</UserMessage>
          <Message>
            <MessageAvatar>AI</MessageAvatar>
            <MessageContent>
              <p>
                Here is a <strong>settings layout</strong> outline with profile,
                notifications, and a danger zone section.
              </p>
              <ul className="flex list-disc flex-col gap-1.5 ps-5 marker:text-muted-foreground/60">
                <li>Profile card for avatar, display name, and email</li>
                <li>Notification preferences grouped by channel</li>
                <li>
                  Danger zone behind a{" "}
                  <code className="rounded-md bg-default px-1.5 py-0.5 font-mono text-[13px]">
                    ConfirmDialog
                  </code>
                </li>
              </ul>
              <MessageActions actions={[ACTIONS[0], ACTIONS[3]]} />
            </MessageContent>
          </Message>
        </Column>
      ),
    },
    {
      name: "Card",
      description:
        "A whole assistant turn on a surface: reasoning, the answer, and sources.",
      render: () => (
        <Column>
          <UserMessage>What changed in Tailwind CSS v4.0?</UserMessage>
          <Message className="flex-col gap-3 rounded-2xl bg-surface px-5 pt-4 pb-5 shadow-surface">
            <TraceCollapsible>
              <TraceCollapsibleTrigger>
                <TraceLine>
                  <TraceTitle>Thought for</TraceTitle>
                  <TraceDescription>6s</TraceDescription>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent>
                Read the v4.0 release post and grouped the changes.
              </TraceCollapsibleContent>
            </TraceCollapsible>
            <MessageContent className="leading-5.5">
              <p>
                Tailwind CSS v4.0 ships a faster engine, CSS-first configuration
                with @theme, and automatic content detection.
              </p>
              <div className="mt-1 flex flex-wrap gap-2 border-t border-separator pt-4">
                {SOURCES.map((source) => (
                  <a
                    key={source}
                    href="https://tailwindcss.com/blog/tailwindcss-v4"
                    className="inline-flex h-6 items-center gap-1.5 rounded-full bg-default ps-1 pe-2 text-xs text-muted-foreground hover:text-foreground focus-visible:focus-ring"
                  >
                    <span className="flex size-4 items-center justify-center rounded-full bg-surface text-[10px]">
                      T
                    </span>
                    {source}
                  </a>
                ))}
              </div>
            </MessageContent>
          </Message>
        </Column>
      ),
    },
    {
      name: "Loading",
      description:
        "A shimmering status while the reply streams, and a skeleton before it starts.",
      render: () => (
        <Column>
          <UserMessage>What is the weather in San Francisco?</UserMessage>
          <Message>
            <MessageAvatar>AI</MessageAvatar>
            <MessageContent>
              <Trace>
                <TraceLine status="running">
                  <TraceTitle>Checking the forecast</TraceTitle>
                </TraceLine>
              </Trace>
              <Spinner className="text-muted-foreground" />
            </MessageContent>
          </Message>
          <Message role="status" aria-busy="true" aria-label="Loading reply">
            <Skeleton className="size-8 rounded-full" />
            <MessageContent className="gap-2 pt-1">
              <Skeleton className="h-3 w-full rounded-full" />
              <Skeleton className="h-3 w-5/6 rounded-full" />
              <Skeleton className="h-3 w-2/3 rounded-full" />
            </MessageContent>
          </Message>
        </Column>
      ),
    },
    {
      name: "Grouped",
      description:
        "Consecutive assistant messages share one avatar; the rest keep its space.",
      render: () => (
        <Column>
          <MessageGroup className="gap-0">
            <Message>
              <MessageAvatar>
                <SparklesIcon className="size-4" />
              </MessageAvatar>
              <MessageContent>
                I found three flights under $400 for next weekend.
              </MessageContent>
            </Message>
            <Message>
              <MessageAvatar aria-hidden="true" className="bg-transparent" />
              <MessageContent>
                The cheapest leaves Friday at 6:40 PM and lands at 9:05 PM.
              </MessageContent>
            </Message>
          </MessageGroup>
        </Column>
      ),
    },
    {
      name: "Header and footer",
      render: () => (
        <Column>
          <Message align="end">
            <MessageContent>
              <MessageHeader>You · 9:41 AM</MessageHeader>
              <Bubble align="end">
                <BubbleContent>
                  Move the standup to 10:30 tomorrow.
                </BubbleContent>
              </Bubble>
              <MessageFooter>Edited</MessageFooter>
            </MessageContent>
          </Message>
          <Message>
            <MessageAvatar>AI</MessageAvatar>
            <MessageContent>
              <MessageHeader className="px-0">Assistant · GPT-4o</MessageHeader>
              <p>
                Done. I moved “Daily standup” to 10:30 AM and notified 6 people.
              </p>
              <MessageActions actions={[ACTIONS[0], ACTIONS[1], ACTIONS[2]]} />
            </MessageContent>
          </Message>
        </Column>
      ),
    },
  ],
};

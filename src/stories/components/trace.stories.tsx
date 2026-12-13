import {
  CheckIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GlobeIcon,
  RotateCcwIcon,
  SearchIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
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

const THINKING =
  "The user wants the headline changes in Tailwind CSS v4.0. I will read the release post, then group the changes into engine, configuration, and new utilities, and keep the answer to three bullet points.";

function ReasoningStory() {
  return (
    <TraceCollapsible defaultOpen>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceTitle>Thought for</TraceTitle>
          <TraceDescription>6s</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{THINKING}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function StatusStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceTitle>Thinking</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <TraceLine>
              <TraceIcon>
                <CheckIcon />
              </TraceIcon>
              <TraceTitle>Read app/signup/actions.ts</TraceTitle>
            </TraceLine>
            <TraceLine status="error">
              <TraceIcon>
                <XIcon />
              </TraceIcon>
              <TraceTitle>Ran the type check</TraceTitle>
              <TraceDescription>signup-form.tsx: 1 type error</TraceDescription>
            </TraceLine>
            <TraceLine status="running">
              <TraceIcon>
                <Spinner />
              </TraceIcon>
              <TraceTitle>Fixing the type error</TraceTitle>
            </TraceLine>
            <TraceLine status="pending">
              <TraceIcon />
              <TraceTitle>Run the signup tests</TraceTitle>
            </TraceLine>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>Stopped after</TraceTitle>
            <TraceDescription>5s</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <TraceLine>
              <TraceIcon>
                <CheckIcon />
              </TraceIcon>
              <TraceTitle>Read app/signup/actions.ts</TraceTitle>
            </TraceLine>
            <TraceLine status="error">
              <TraceIcon>
                <XIcon />
              </TraceIcon>
              <TraceTitle>Ran the type check</TraceTitle>
              <TraceDescription>signup-form.tsx: 1 type error</TraceDescription>
            </TraceLine>
            <TraceLine className="text-muted-foreground">
              <TraceIcon>
                <span className="size-1.5 rounded-xs bg-muted-foreground" />
              </TraceIcon>
              <TraceTitle>Fixing the type error</TraceTitle>
            </TraceLine>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  );
}

const STEPS = [
  { icon: SearchIcon, title: "Searched the web", detail: "4 results" },
  { icon: GlobeIcon, title: "Read tailwindcss.com/blog", detail: "1.2s" },
  { icon: FileTextIcon, title: "Read the upgrade guide", detail: "0.8s" },
] as const;

// Steps arrive one at a time while the label shimmers, then the block settles
// into "Worked for 4s".
function StreamingStory() {
  const [done, setDone] = useState(0);
  const [run, setRun] = useState(0);
  const streaming = done < STEPS.length;

  useEffect(() => {
    if (!streaming) {
      return;
    }
    const interval = setInterval(() => setDone((value) => value + 1), 1200);
    return () => clearInterval(interval);
  }, [streaming]);

  return (
    <div key={run} className="flex w-full flex-col items-start gap-6">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          {streaming ? (
            <TraceLine status="running">
              <TraceTitle>Working</TraceTitle>
            </TraceLine>
          ) : (
            <TraceLine>
              <TraceTitle>Worked for</TraceTitle>
              <TraceDescription>4s</TraceDescription>
            </TraceLine>
          )}
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {STEPS.map((step, index) => {
              const Icon = step.icon;
              if (index > done) {
                return null;
              }
              const status = index === done ? "running" : undefined;
              return (
                <TraceLine key={step.title} status={status}>
                  <TraceIcon>
                    {status === "running" ? <Spinner /> : <Icon />}
                  </TraceIcon>
                  <TraceTitle>{step.title}</TraceTitle>
                  {status === "running" ? null : (
                    <TraceDescription>{step.detail}</TraceDescription>
                  )}
                </TraceLine>
              );
            })}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <Button
        size="sm"
        variant="tertiary"
        onClick={() => {
          setDone(0);
          setRun((value) => value + 1);
        }}
      >
        <RotateCcwIcon />
        Replay
      </Button>
    </div>
  );
}

function HistoryStory() {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceTitle>Explored 3 files</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {["app/layout.tsx", "app/page.tsx", "components/hero.tsx"].map(
            (file) => (
              <TraceLine key={file}>
                <TraceIcon>
                  <CheckIcon />
                </TraceIcon>
                <TraceTitle>Read {file}</TraceTitle>
              </TraceLine>
            ),
          )}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function LinesStory() {
  return (
    <Trace>
      <TraceLine>
        <TraceTitle>Searched “react compiler memoization”</TraceTitle>
        <TraceDescription>12 results</TraceDescription>
      </TraceLine>
      <a href="https://react.dev/learn/react-compiler">
        <TraceLine>
          <TraceTitle>react.dev/learn/react-compiler</TraceTitle>
          <TraceIcon>
            <ExternalLinkIcon />
          </TraceIcon>
        </TraceLine>
      </a>
      <button type="button">
        <TraceLine>
          <TraceTitle>Ran pnpm test</TraceTitle>
          <TraceDescription>2.4s</TraceDescription>
        </TraceLine>
      </button>
      <TraceLine status="running">
        <TraceTitle>Writing the summary</TraceTitle>
      </TraceLine>
      <TraceLine status="pending">
        <TraceTitle>Open a pull request</TraceTitle>
      </TraceLine>
    </Trace>
  );
}

function ToolCallStory() {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <TerminalIcon />
          </TraceIcon>
          <TraceTitle>Ran pnpm typecheck</TraceTitle>
          <TraceDescription>3.1s</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="font-mono text-xs">
        $ next typegen && tsc --noEmit
        <br />✓ Types generated successfully
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export const stories: StoryFile = {
  description:
    "An agent's reasoning and steps: a collapsible “Thought for 6s” trigger over the thinking text or a chain of steps.",
  layout: "padded",
  stories: [
    {
      name: "Reasoning",
      description: "A finished thought; the duration is emphasized.",
      render: ReasoningStory,
    },
    {
      name: "Step status",
      description:
        "Complete, error, running, and pending steps, and the same run stopped.",
      render: StatusStory,
    },
    {
      name: "Streaming",
      description: "Steps arrive while the label shimmers.",
      render: StreamingStory,
    },
    {
      name: "History",
      description: "A saved trace, collapsed.",
      render: HistoryStory,
    },
    {
      name: "Lines",
      description: "Plain lines, as links and buttons, with descriptions.",
      render: LinesStory,
    },
    {
      name: "Tool call",
      render: ToolCallStory,
    },
  ],
};

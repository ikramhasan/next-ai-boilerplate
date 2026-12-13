import { FileTextIcon, RotateCcwIcon, RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  AgentProgress,
  AgentProgressContent,
  AgentProgressFooter,
  AgentProgressHeader,
  AgentProgressHeaderAction,
  AgentProgressHeaderRow,
  AgentProgressIndicator,
  AgentProgressList,
  type AgentProgressStatus,
  AgentProgressStatusMark,
  AgentProgressSummary,
  AgentProgressTask,
  AgentProgressTaskActions,
  AgentProgressTaskDescription,
  type AgentProgressTaskStatus,
  AgentProgressTaskTitle,
  AgentProgressTitle,
} from "@/components/ui/agent-progress";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Loader } from "@/components/ui/loader";
import { Message, MessageContent } from "@/components/ui/message";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";

interface ReleaseTask {
  id: string;
  title: string;
  activeLabel: string;
  seconds: number;
  approval?: boolean;
}

const RELEASE_TASKS: readonly ReleaseTask[] = [
  {
    id: "bump",
    title: "Bump versions in 12 packages",
    activeLabel: "Bumping versions in 12 packages",
    seconds: 8,
  },
  {
    id: "changelog",
    title: "Generate the changelog",
    activeLabel: "Generating the changelog",
    seconds: 21,
  },
  {
    id: "tests",
    title: "Run the test suite",
    activeLabel: "Running the test suite",
    seconds: 96,
  },
  {
    id: "build",
    title: "Build and check bundle size",
    activeLabel: "Building and checking bundle size",
    seconds: 58,
  },
  {
    id: "publish",
    title: "Publish to npm",
    activeLabel: "Publishing to npm",
    seconds: 23,
    approval: true,
  },
  {
    id: "notes",
    title: "Draft the release notes",
    activeLabel: "Drafting the release notes",
    seconds: 46,
  },
];

function formatDuration(seconds: number) {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

type Outcome = "complete" | "skipped";

interface RunState {
  /** Tasks listed so far; the plan arrives one task at a time. */
  planned: number;
  running: boolean;
  /** Outcomes of the finished tasks, in order. */
  finished: readonly Outcome[];
  approved: boolean;
}

const INITIAL_RUN: RunState = {
  planned: 1,
  running: false,
  finished: [],
  approved: false,
};

// The next step: list another planned task, start running, or finish a task.
function advance(state: RunState, planSize: number, total: number): RunState {
  if (!state.running) {
    return state.planned < planSize
      ? { ...state, planned: state.planned + 1 }
      : { ...state, running: true, planned: total };
  }
  return {
    ...state,
    finished: [...state.finished, "complete"],
    approved: false,
  };
}

// Drives a simulated run: the plan arrives (`planSize` tasks, one at a time;
// 0 starts running with every task), then each task takes its turn. A task
// that needs approval waits for `approve` or `skip`.
function useReleaseRun(tasks: readonly ReleaseTask[], planSize: number) {
  const initial: RunState =
    planSize === 0
      ? { ...INITIAL_RUN, running: true, planned: tasks.length }
      : INITIAL_RUN;
  const [run, setRun] = useState(initial);
  const current = tasks[run.finished.length];
  const awaiting = run.running && current?.approval === true && !run.approved;
  const done = run.finished.length === tasks.length;

  let delay = 1300;
  if (!run.running) {
    delay = run.planned < planSize ? 450 : 800;
  }

  useEffect(() => {
    if (done || awaiting) {
      return;
    }
    const timeout = setTimeout(
      () => setRun(advance(run, planSize, tasks.length)),
      delay,
    );
    return () => clearTimeout(timeout);
  }, [run, done, awaiting, delay, planSize, tasks.length]);

  let status: AgentProgressStatus = "running";
  if (!run.running) {
    status = "planning";
  } else if (done) {
    status = "complete";
  } else if (awaiting) {
    status = "awaiting-input";
  }

  const taskStatus = (index: number): AgentProgressTaskStatus => {
    const outcome = run.finished[index];
    if (outcome) {
      return outcome;
    }
    if (run.running && index === run.finished.length) {
      return awaiting ? "requires-action" : "active";
    }
    return "pending";
  };

  const elapsed = run.finished.reduce(
    (total, outcome, index) =>
      outcome === "complete" ? total + (tasks[index]?.seconds ?? 0) : total,
    0,
  );

  return {
    status,
    planned: run.planned,
    completed: run.finished.length,
    elapsed,
    taskStatus,
    approve: () => setRun((state) => ({ ...state, approved: true })),
    skip: () =>
      setRun((state) => ({
        ...state,
        finished: [...state.finished, "skipped"],
        approved: false,
      })),
    replay: () => setRun(initial),
  };
}

function ReplayButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="tertiary" onClick={onClick}>
      <RotateCcwIcon />
      Replay
    </Button>
  );
}

// The plan arrives task by task, runs, stops for approval before publishing,
// and collapses to its header and results when it's done.
function UsageStory() {
  const run = useReleaseRun(RELEASE_TASKS, 5);
  const [key, setKey] = useState(0);
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-4">
      <AgentProgress key={key} status={run.status}>
        {({ open }) => (
          <>
            <AgentProgressHeader>
              <AgentProgressTitle>
                Prepare the v2.4.0 release
              </AgentProgressTitle>
              {open ? null : <AgentProgressStatusMark />}
              <AgentProgressSummary
                statusLabel={
                  run.status === "complete" ? "Ready to ship" : undefined
                }
              >
                {run.status === "planning"
                  ? null
                  : `${run.completed} of ${RELEASE_TASKS.length} · ${formatDuration(run.elapsed)}`}
              </AgentProgressSummary>
              <AgentProgressIndicator />
            </AgentProgressHeader>
            <AgentProgressContent>
              <AgentProgressList>
                {RELEASE_TASKS.slice(0, run.planned).map((task, index) => {
                  const status = run.taskStatus(index);
                  return (
                    <AgentProgressTask
                      key={task.id}
                      status={status}
                      activeLabel={task.activeLabel}
                      elapsed={
                        status === "complete"
                          ? formatDuration(task.seconds)
                          : undefined
                      }
                    >
                      <AgentProgressTaskTitle>
                        {task.title}
                      </AgentProgressTaskTitle>
                      {status === "requires-action" ? (
                        <>
                          <AgentProgressTaskDescription>
                            Publish 12 packages under the latest tag
                          </AgentProgressTaskDescription>
                          <AgentProgressTaskActions>
                            <Button size="sm" onClick={run.approve}>
                              Publish
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={run.skip}
                            >
                              Skip
                            </Button>
                          </AgentProgressTaskActions>
                        </>
                      ) : null}
                    </AgentProgressTask>
                  );
                })}
              </AgentProgressList>
            </AgentProgressContent>
            {run.status === "complete" ? (
              <AgentProgressFooter>
                <Badge variant="secondary">
                  <FileTextIcon />
                  CHANGELOG.md
                </Badge>
                <Badge variant="secondary">
                  <FileTextIcon />
                  v2.4.0 notes
                </Badge>
              </AgentProgressFooter>
            ) : null}
          </>
        )}
      </AgentProgress>
      <ReplayButton
        onClick={() => {
          run.replay();
          setKey((value) => value + 1);
        }}
      />
    </div>
  );
}

type HaltedRun = "awaiting-input" | "error" | "stopped";

const HALTED: Record<
  HaltedRun,
  {
    label: string;
    statuses: readonly AgentProgressTaskStatus[];
    collapsed: string;
    expanded: string;
  }
> = {
  "awaiting-input": {
    label: "Needs input",
    statuses: [
      "complete",
      "complete",
      "complete",
      "complete",
      "requires-action",
      "pending",
    ],
    collapsed: "Publish to npm",
    expanded: "4 of 6 · 3m 03s",
  },
  error: {
    label: "Needs retry",
    statuses: [
      "complete",
      "complete",
      "complete",
      "error",
      "pending",
      "pending",
    ],
    collapsed: "Build and check bundle size",
    expanded: "3 of 6 · 2m 05s",
  },
  stopped: {
    label: "Stopped",
    statuses: [
      "complete",
      "complete",
      "active",
      "pending",
      "pending",
      "pending",
    ],
    collapsed: "2 of 6 · Run the test suite",
    expanded: "2 of 6 · 29s",
  },
};

function isHaltedRun(value: unknown): value is HaltedRun {
  return value === "awaiting-input" || value === "error" || value === "stopped";
}

// A halted run, collapsed: the summary leads with the status mark and the task
// that needs attention. A failed run offers Retry in the header.
function CollapsedHeaderStory() {
  const [state, setState] = useState<HaltedRun>("error");
  const halted = HALTED[state];
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <Tabs
        value={state}
        onValueChange={(value) => {
          if (isHaltedRun(value)) {
            setState(value);
          }
        }}
      >
        <TabsList aria-label="Run state">
          {(Object.keys(HALTED) as HaltedRun[]).map((value) => (
            <TabsTrigger key={value} value={value}>
              {HALTED[value].label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <AgentProgress status={state} defaultOpen={false}>
        {({ open }) => (
          <>
            <AgentProgressHeaderRow>
              <AgentProgressHeader>
                <AgentProgressTitle>
                  Prepare the v2.4.0 release
                </AgentProgressTitle>
                {open ? null : <AgentProgressStatusMark />}
                <AgentProgressSummary>
                  {open ? halted.expanded : halted.collapsed}
                </AgentProgressSummary>
                <AgentProgressIndicator />
              </AgentProgressHeader>
              {state === "error" && !open ? (
                <AgentProgressHeaderAction>
                  <Button size="sm" variant="tertiary">
                    <RotateCwIcon />
                    Retry
                  </Button>
                </AgentProgressHeaderAction>
              ) : null}
            </AgentProgressHeaderRow>
            <AgentProgressContent>
              <AgentProgressList>
                {RELEASE_TASKS.map((task, index) => {
                  const status = halted.statuses[index] ?? "pending";
                  return (
                    <AgentProgressTask
                      key={task.id}
                      status={status}
                      elapsed={
                        status === "complete"
                          ? formatDuration(task.seconds)
                          : undefined
                      }
                    >
                      <AgentProgressTaskTitle>
                        {task.title}
                      </AgentProgressTaskTitle>
                      {status === "requires-action" ? (
                        <>
                          <AgentProgressTaskDescription>
                            Publish 12 packages under the latest tag
                          </AgentProgressTaskDescription>
                          <AgentProgressTaskActions>
                            <Button size="sm">Publish</Button>
                            <Button size="sm" variant="ghost">
                              Review first
                            </Button>
                          </AgentProgressTaskActions>
                        </>
                      ) : null}
                      {status === "error" ? (
                        <>
                          <AgentProgressTaskDescription>
                            Size budget needs an update · 48.2 of 48 kB
                          </AgentProgressTaskDescription>
                          <AgentProgressTaskActions>
                            <Button size="sm" variant="tertiary">
                              <RotateCwIcon />
                              Retry
                            </Button>
                          </AgentProgressTaskActions>
                        </>
                      ) : null}
                      {status === "active" ? (
                        <AgentProgressTaskDescription>
                          812 of 1,284 tests
                        </AgentProgressTaskDescription>
                      ) : null}
                    </AgentProgressTask>
                  );
                })}
              </AgentProgressList>
            </AgentProgressContent>
          </>
        )}
      </AgentProgress>
    </div>
  );
}

const REASONING =
  "The release needs new versions, a changelog, a green test run and a bundle check before anything ships. I will plan those steps, then draft the notes from the changelog.";

const REASONING_TASKS: readonly ReleaseTask[] = RELEASE_TASKS.filter(
  (task) => task.id !== "publish",
);

// Reasoning first, then the plan: the thinking streams and settles into
// "Thought for 2s", the plan runs and collapses, and the reply follows.
function WithReasoningStory() {
  const [run, setRun] = useState(0);
  return <ReasoningRun key={run} onReplay={() => setRun((v) => v + 1)} />;
}

function ReasoningRun({ onReplay }: { onReplay: () => void }) {
  const [streamed, setStreamed] = useState(0);
  const [thinkingOpen, setThinkingOpen] = useState(true);
  const thinking = streamed < REASONING.length;

  useEffect(() => {
    if (!thinking) {
      return;
    }
    const interval = setInterval(
      () => setStreamed((value) => Math.min(value + 6, REASONING.length)),
      40,
    );
    return () => clearInterval(interval);
  }, [thinking]);

  // The thinking collapses shortly after it ends.
  useEffect(() => {
    if (thinking) {
      return;
    }
    const timeout = setTimeout(() => setThinkingOpen(false), 600);
    return () => clearTimeout(timeout);
  }, [thinking]);

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Message align="end">
        <MessageContent>
          <Bubble align="end">
            <BubbleContent>
              Get v2.4.0 ready to ship and draft the release notes.
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      <div className="flex flex-col gap-3 text-sm">
        <TraceCollapsible open={thinkingOpen} onOpenChange={setThinkingOpen}>
          <TraceCollapsibleTrigger>
            {thinking ? (
              <TraceLine status="running">
                <Loader variant="grid" size="sm" aria-hidden="true" />
                <TraceTitle>Thinking</TraceTitle>
              </TraceLine>
            ) : (
              <TraceLine>
                <TraceTitle>Thought for</TraceTitle>
                <TraceDescription>2s</TraceDescription>
              </TraceLine>
            )}
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            {REASONING.slice(0, streamed)}
          </TraceCollapsibleContent>
        </TraceCollapsible>
        {thinking ? null : <ReasoningPlan onReplay={onReplay} />}
      </div>
    </div>
  );
}

function ReasoningPlan({ onReplay }: { onReplay: () => void }) {
  const run = useReleaseRun(REASONING_TASKS, 4);
  return (
    <>
      <AgentProgress status={run.status}>
        <AgentProgressHeader>
          <AgentProgressTitle>Prepare the v2.4.0 release</AgentProgressTitle>
          <AgentProgressSummary>
            {run.status === "planning"
              ? null
              : `${run.completed} of ${REASONING_TASKS.length}`}
          </AgentProgressSummary>
          <AgentProgressIndicator />
        </AgentProgressHeader>
        <AgentProgressContent>
          <AgentProgressList>
            {REASONING_TASKS.slice(0, run.planned).map((task, index) => (
              <AgentProgressTask
                key={task.id}
                status={run.taskStatus(index)}
                activeLabel={task.activeLabel}
              >
                <AgentProgressTaskTitle>{task.title}</AgentProgressTaskTitle>
              </AgentProgressTask>
            ))}
          </AgentProgressList>
        </AgentProgressContent>
      </AgentProgress>
      {run.status === "complete" ? (
        <>
          <p className="leading-relaxed text-foreground">
            v2.4.0 is ready to ship. Tests pass, the bundle is within budget,
            and the notes are drafted.
          </p>
          <ReplayButton onClick={onReplay} />
        </>
      ) : null}
    </>
  );
}

const PLAIN_TASKS: readonly ReleaseTask[] = RELEASE_TASKS.filter(
  (task) => task.id !== "publish" && task.id !== "build",
);

// A compact task list inside an assistant message.
function PlainStory() {
  const [run, setRun] = useState(0);
  return <PlainRun key={run} onReplay={() => setRun((v) => v + 1)} />;
}

function PlainRun({ onReplay }: { onReplay: () => void }) {
  const run = useReleaseRun(PLAIN_TASKS, 0);
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3 text-sm">
      <p className="leading-relaxed text-foreground">
        I'll get v2.4.0 ready, then draft the release notes.
      </p>
      <AgentProgress status={run.status} variant="plain" size="sm">
        <AgentProgressHeader>
          <AgentProgressTitle>Tasks</AgentProgressTitle>
          <AgentProgressSummary>
            {`${run.completed} of ${PLAIN_TASKS.length}`}
          </AgentProgressSummary>
          <AgentProgressIndicator />
        </AgentProgressHeader>
        <AgentProgressContent>
          <AgentProgressList>
            {PLAIN_TASKS.map((task, index) => (
              <AgentProgressTask
                key={task.id}
                status={run.taskStatus(index)}
                activeLabel={task.activeLabel}
              >
                <AgentProgressTaskTitle>{task.title}</AgentProgressTaskTitle>
              </AgentProgressTask>
            ))}
          </AgentProgressList>
        </AgentProgressContent>
      </AgentProgress>
      {run.status === "complete" ? <ReplayButton onClick={onReplay} /> : null}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "An agent's plan with the progress of each task, inline in chat or in a side panel.",
  stories: [
    { name: "Usage", render: UsageStory },
    {
      name: "Collapsed header",
      description:
        "The collapsed summary leads with the status mark and the current task; a safe action like Retry sits in the header.",
      render: CollapsedHeaderStory,
    },
    {
      name: "With reasoning",
      description:
        "Reasoning before the plan in the assistant message: the thinking first, then the plan.",
      render: WithReasoningStory,
    },
    {
      name: "Plain",
      description: '`variant="plain"` with `size="sm"` inside a chat message.',
      render: PlainStory,
    },
  ],
};

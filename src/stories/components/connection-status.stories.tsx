import { ArrowDownIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  type ConnectionState,
  ConnectionStatus,
  ConnectionStatusAction,
} from "@/components/ui/connection-status";

// A stand-in composer: the pill floats above it without moving it.
function Composer({ children }: { children?: ReactNode }) {
  return (
    <div className="relative mt-14 w-full max-w-xl">
      {children}
      <div className="flex h-24 items-start rounded-3xl bg-surface p-4 text-sm text-muted-foreground shadow-surface">
        Ask anything…
      </div>
    </div>
  );
}

function StatesStory() {
  const states: [ConnectionState, ReactNode?][] = [
    ["reconnecting"],
    ["offline", <ConnectionStatusAction key="retry" />],
    ["resumed"],
    [
      "completed-away",
      <ConnectionStatusAction key="show">
        <ArrowDownIcon aria-hidden="true" />
        Show
      </ConnectionStatusAction>,
    ],
  ];
  return (
    <div className="flex w-full flex-col items-center gap-2">
      {states.map(([status, action]) => (
        <Composer key={status}>
          <ConnectionStatus
            status={status}
            attempt={status === "reconnecting" ? 3 : undefined}
            dismissAfter={null}
          >
            {action}
          </ConnectionStatus>
        </Composer>
      ))}
    </div>
  );
}

const SCRIPT: Array<{ status: ConnectionState; attempt?: number; ms: number }> =
  [
    { status: "connected", ms: 1200 },
    { status: "reconnecting", attempt: 1, ms: 1400 },
    { status: "reconnecting", attempt: 2, ms: 1400 },
    { status: "offline", ms: 2200 },
    { status: "reconnecting", attempt: 3, ms: 1200 },
    { status: "resumed", ms: 3600 },
    { status: "completed-away", ms: 3000 },
  ];

// Drops, retries, goes offline, comes back, then reports a reply that
// finished meanwhile. The composer and the text above it never move.
function LiveStory() {
  const [step, setStep] = useState(0);
  const current = SCRIPT[step % SCRIPT.length] ?? SCRIPT[0];

  useEffect(() => {
    const timer = setTimeout(() => setStep((value) => value + 1), current?.ms);
    return () => clearTimeout(timer);
  }, [current]);

  return (
    <div className="flex w-full flex-col items-center">
      <p className="w-full max-w-xl text-sm text-muted-foreground">
        The last reply is still streaming in above this line.
      </p>
      <Composer>
        <ConnectionStatus
          status={current?.status ?? "connected"}
          attempt={current?.attempt}
        >
          {current?.status === "offline" ? <ConnectionStatusAction /> : null}
        </ConnectionStatus>
      </Composer>
    </div>
  );
}

// Flip statuses as fast as you like: the pill retargets mid-transition.
function InterruptStory() {
  const [status, setStatus] = useState<ConnectionState>("connected");
  const options: ConnectionState[] = [
    "connected",
    "reconnecting",
    "offline",
    "resumed",
    "completed-away",
  ];
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-1.5">
        {options.map((option) => (
          <Button
            key={option}
            size="xs"
            variant={option === status ? "default" : "tertiary"}
            onClick={() => setStatus(option)}
          >
            {option}
          </Button>
        ))}
      </div>
      <Composer>
        <ConnectionStatus status={status} attempt={2} />
      </Composer>
    </div>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div className="w-full max-w-xs">
        <Composer>
          <ConnectionStatus
            status="reconnecting"
            attempt={1284}
            dismissAfter={null}
          >
            <ConnectionStatusAction />
          </ConnectionStatus>
        </Composer>
      </div>
      <div className="w-full max-w-xs">
        <Composer>
          <ConnectionStatus
            status="completed-away"
            label="Die Antwort wurde fertiggestellt, während Sie weg waren"
            dismissAfter={null}
          >
            <ConnectionStatusAction>Anzeigen</ConnectionStatusAction>
          </ConnectionStatus>
        </Composer>
      </div>
      <div dir="rtl" className="w-full max-w-xs">
        <Composer>
          <ConnectionStatus
            status="offline"
            label="أنت غير متصل بالإنترنت"
            dismissAfter={null}
          />
        </Composer>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A pill that floats above the composer while the live stream is interrupted. It is absolutely positioned inside the composer's `relative` wrapper, so it never moves the composer or the message list. `resumed` hides itself after 2.5s.",
  layout: "padded",
  stories: [
    {
      name: "States",
      description:
        "Reconnecting (attempt 3), offline with retry, back online, and finished while you were away.",
      render: StatesStory,
    },
    {
      name: "Live",
      description: "A scripted outage, looping.",
      render: LiveStory,
    },
    {
      name: "Interrupt",
      description:
        "Switch states mid-transition; the pill retargets instead of restarting.",
      render: InterruptStory,
    },
    {
      name: "Worst case",
      description:
        "A four-digit attempt count, a long German label, right-to-left, in a 320px column.",
      render: WorstCaseStory,
    },
  ],
};

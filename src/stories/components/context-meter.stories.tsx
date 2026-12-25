import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { ContextMeter } from "@/components/ui/context-meter";

function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-surface px-2 py-1.5 shadow-surface">
      {children}
    </div>
  );
}

function UsageStory() {
  return (
    <Toolbar>
      <ContextMeter used={42_180} limit={200_000} />
    </Toolbar>
  );
}

function CompactStory() {
  return (
    <Toolbar>
      <ContextMeter percent={42} onCompact={() => undefined} />
    </Toolbar>
  );
}

function StatesStory() {
  const cases: [string, number][] = [
    ["Empty", 0],
    ["Under 1%", 900],
    ["Half", 100_000],
    ["Warning (82%)", 164_000],
    ["Danger (97%)", 194_000],
    ["Full", 200_000],
  ];
  return (
    <div className="flex flex-col gap-3">
      {cases.map(([label, used]) => (
        <div key={label} className="flex items-center gap-3">
          <Toolbar>
            <ContextMeter used={used} limit={200_000} />
          </Toolbar>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
      ))}
    </div>
  );
}

// The conversation grows turn by turn until the window is nearly full.
function GrowingStory() {
  const [used, setUsed] = useState(12_000);

  useEffect(() => {
    const timer = setInterval(
      () => setUsed((value) => (value >= 198_000 ? 12_000 : value + 9_000)),
      600,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <Toolbar>
      <ContextMeter
        used={used}
        limit={200_000}
        details="Older messages are summarised at 95%."
      />
    </Toolbar>
  );
}

// What a user (not an admin) gets: a whole percentage, no token figures in
// the popover, the accessible name or the DOM.
function PercentOnlyStory() {
  const cases: [string, number][] = [
    ["Under 1% (rounded up to 1)", 1],
    ["A third", 34],
    ["Warning (82%)", 82],
    ["Danger (97%)", 97],
    ["Full", 100],
  ];
  return (
    <div className="flex flex-col gap-3">
      {cases.map(([label, percent]) => (
        <div key={label} className="flex items-center gap-3">
          <Toolbar>
            <ContextMeter percent={percent} />
          </Toolbar>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
      ))}
    </div>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Toolbar>
          <ContextMeter used={2_400_000} limit={2_000_000} />
        </Toolbar>
        <span className="text-xs text-muted-foreground">
          Over the limit (2.4M of 2M)
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Toolbar>
          <ContextMeter used={1_284_391} limit={0} />
        </Toolbar>
        <span className="text-xs text-muted-foreground">Unknown limit (0)</span>
      </div>
      <div className="flex items-center gap-3">
        <Toolbar>
          <ContextMeter
            used={7_999}
            limit={8_192}
            label="Контекстное окно"
            details="Модель: llama-3.1-8b-instruct-q4_K_M.gguf"
          />
        </Toolbar>
        <span className="text-xs text-muted-foreground">
          Small window, Russian label
        </span>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "A tiny ring for the composer toolbar showing how much of the context window the conversation fills. Hover or press for exact figures (admins) or the percentage only (everyone else), and to compact the conversation. From 80% it turns warning and shows the percentage; from 95% danger.",
  layout: "padded",
  stories: [
    { name: "Usage", render: UsageStory },
    {
      name: "Compact now",
      description: "The conversation can be summarized: press the ring.",
      render: CompactStory,
    },
    {
      name: "States",
      description: "Empty, a sliver, half, warning, danger, full.",
      render: StatesStory,
    },
    {
      name: "Percent only",
      description:
        "The mode everyone but an admin gets: a percentage computed on the server, no token counts anywhere.",
      render: PercentOnlyStory,
    },
    {
      name: "Growing",
      description: "The arc eases as the conversation grows.",
      render: GrowingStory,
    },
    {
      name: "Worst case",
      description: "Over the limit, an unknown (zero) limit, a long label.",
      render: WorstCaseStory,
    },
  ],
};

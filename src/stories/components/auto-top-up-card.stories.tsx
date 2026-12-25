import { useState } from "react";
import { AutoTopUpCard } from "@/components/billing/auto-top-up-card";
import type { StoryFile } from "@/components/storyboard/types";
import type { AutoTopUpView } from "@/lib/billing/auto-top-up";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * Auto top-up on the billing page: off, on, on but waiting, and switched
 * off by a failure. The switch and the dialog work, with a short pause
 * like a round trip; the real one leaves for a checkout the first time.
 */

const OFF: AutoTopUpView = {
  on: false,
  choice: null,
  hasCard: false,
  offReason: null,
  waiting: null,
  canChange: true,
};

const ON: AutoTopUpView = {
  on: true,
  choice: { pack: "credits-1000", threshold: 250, monthlyLimitCents: 5000 },
  hasCard: true,
  offReason: null,
  waiting: null,
  canChange: true,
};

function Fake({
  initial,
  failing = false,
}: {
  initial: AutoTopUpView;
  failing?: boolean;
}) {
  const [view, setView] = useState(initial);
  const attempt = async (next: AutoTopUpView) => {
    await later(null, 600);
    if (failing) {
      return {
        ok: false as const,
        error: "That didn't work. Try again in a moment.",
      };
    }
    setView(next);
    return { ok: true as const };
  };
  return (
    <div className="max-w-2xl">
      <AutoTopUpCard
        view={view}
        onSave={({ newCard: _newCard, ...choice }) =>
          attempt({ ...ON, choice })
        }
        onTurnOff={() =>
          attempt({ ...view, on: false, offReason: "user", waiting: null })
        }
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Auto top-up: a pack bought when the balance runs low, up to a monthly limit.",
  stories: [
    { name: "Off", render: () => <Fake initial={OFF} /> },
    { name: "On", render: () => <Fake initial={ON} /> },
    {
      name: "Monthly limit reached",
      render: () => <Fake initial={{ ...ON, waiting: "limit" }} />,
    },
    {
      name: "On hold",
      render: () => <Fake initial={{ ...ON, waiting: "hold" }} />,
    },
    {
      name: "Card declined",
      render: () => (
        <Fake initial={{ ...ON, on: false, offReason: "declined" }} />
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <div className="max-w-70">
          <Fake
            initial={{
              ...ON,
              choice: {
                pack: "credits-10000",
                threshold: 5000,
                monthlyLimitCents: 100_000,
              },
            }}
          />
          <Fake
            initial={{
              ...OFF,
              choice: ON.choice,
              offReason: "unknown",
            }}
          />
        </div>
      ),
    },
    { name: "Changes fail", render: () => <Fake initial={ON} failing /> },
  ],
};

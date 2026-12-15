import type { StoryFile } from "@/components/storyboard/types";
import {
  UsageDashboard,
  type UsageDashboardProps,
} from "@/components/usage/usage-dashboard";
import { UsageDashboardSkeleton } from "@/components/usage/usage-skeleton";
import {
  atCap,
  freeToolRequests,
  heavyUsage,
  interruptedCalls,
  nearCap,
  noUsage,
  paidToolRequests,
  singleDay,
  typicalMonth,
  unknownPrices,
} from "@/stories/usage-fixtures";

function Dashboard({ data }: { data: UsageDashboardProps }) {
  return (
    <div className="w-full max-w-6xl">
      <UsageDashboard {...data} />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Everything under the usage page's title, from plain props: range switch, spend headline, today's spend against the daily limit, tokens by type, the chart by day and the table by model. It lays out by its own width (container queries), so it fits the app shell and narrow panels alike. Switching the range in a story writes `?range=` but the fixture stays.",
  layout: "padded",
  stories: [
    {
      name: "Typical month",
      render: () => <Dashboard data={typicalMonth} />,
    },
    {
      name: "Heavy usage",
      description:
        "Billions of tokens and thousands of dollars over 90 days, under a raised limit.",
      render: () => <Dashboard data={heavyUsage} />,
    },
    {
      name: "Single day",
      description: "A first day: one model, three calls, all today.",
      render: () => <Dashboard data={singleDay} />,
    },
    {
      name: "No data",
      render: () => <Dashboard data={noUsage} />,
    },
    {
      name: "Unknown prices",
      description:
        "A model with no known price and a few stray misses: costs say what they leave out, and the model's cost reads Unknown.",
      render: () => <Dashboard data={unknownPrices} />,
    },
    {
      name: "Tool requests",
      description:
        "Web search through TinyFish: requests and pages counted in their own table, free, so cost and credits do not move.",
      render: () => <Dashboard data={freeToolRequests} />,
    },
    {
      name: "Paid tool requests",
      description:
        "Credits on and a paid search provider ($5 per 1,000): the headline cost says what the tools added, and credits and margin include them. An operation missing from TOOL_PRICES shows its stored name.",
      render: () => <Dashboard data={paidToolRequests} />,
    },
    {
      name: "Interrupted calls",
      description:
        "Calls cut off by the stop button or a crash before Claude reported their usage: the spend says how many, since their output is not counted.",
      render: () => <Dashboard data={interruptedCalls} />,
    },
    {
      name: "Near the limit",
      render: () => <Dashboard data={nearCap} />,
    },
    {
      name: "At the limit",
      description:
        "Today's spend reached the cap; the chart draws the limit once a day comes near it.",
      render: () => <Dashboard data={atCap} />,
    },
    {
      name: "Narrow (390px)",
      description: "A phone-width column: the same props at 390px.",
      render: () => (
        <div className="w-[390px] max-w-full">
          <UsageDashboard {...typicalMonth} />
        </div>
      ),
    },
    {
      name: "Loading",
      description:
        "The skeleton the page streams first: same widgets and heights as the loaded dashboard.",
      render: () => (
        <div className="w-full max-w-6xl">
          <UsageDashboardSkeleton />
        </div>
      ),
    },
  ],
};

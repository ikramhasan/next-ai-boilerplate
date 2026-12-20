import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  CreditMeter,
  CreditMeterCompact,
  CreditMeterCompactSkeleton,
  CreditMeterSkeleton,
} from "@/components/ui/credit-meter";
import { creditsToMicros } from "@/lib/credits/math";
import type { CreditMeterBalance } from "@/lib/credits/meter-state";

/*
 * Every state of the sidebar's credit meter, as the card (expanded sidebar,
 * phone sheet) and as the ring (collapsed icon rail), at the sidebar's
 * real width. Balances are in micro-credits, as the server sends them.
 */

function balance(granted: number, used: number): CreditMeterBalance {
  return {
    grantedMicros: creditsToMicros(granted),
    usedMicros: creditsToMicros(used),
    remainingMicros: creditsToMicros(granted) - creditsToMicros(used),
  };
}

interface Case {
  label: string;
  plan?: string;
  balance: CreditMeterBalance;
  unlimited?: boolean;
  /** The link to the plans, as the Free plan has where plans are sold. */
  upgrade?: boolean;
  /** The link to the credit packs, as a paid plan has once running low. */
  buy?: boolean;
}

/** The sidebar's links, without their navigation. */
const UPGRADE = <span className="font-medium text-link">Upgrade</span>;
const BUY = <span className="font-medium text-link">Buy credits</span>;

function actionOf(item: Case): ReactNode {
  if (item.upgrade) {
    return UPGRADE;
  }
  return item.buy ? BUY : undefined;
}

const CASES: Case[] = [
  { label: "Normal (64% used)", balance: balance(500, 320) },
  { label: "Fresh account", balance: balance(500, 0) },
  {
    label: "Free, where plans are sold",
    balance: balance(500, 320),
    upgrade: true,
  },
  {
    label: "Out of credits, with the way out",
    balance: balance(500, 500),
    upgrade: true,
  },
  { label: "A paid plan's month", plan: "Pro", balance: balance(10_500, 320) },
  {
    label: "A paid plan, running low",
    plan: "Plus",
    balance: balance(2000, 1720),
    buy: true,
  },
  {
    label: "A paid plan, out of credits",
    plan: "Plus",
    balance: balance(2000, 2000),
    buy: true,
  },
  { label: "Low (82% used)", balance: balance(500, 410.5) },
  { label: "Out of credits", balance: balance(500, 500) },
  { label: "Overdrawn (bar clamps)", balance: balance(500, 512.43) },
  { label: "Zero grant", balance: balance(0, 0) },
  {
    label: "Admin: metered, not limited",
    balance: balance(500, 812.4),
    unlimited: true,
  },
];

const WORST_CASES: Case[] = [
  { label: "Very large numbers", balance: balance(50_000_000, 12_345_678.9) },
  {
    label: "Very large, low",
    balance: balance(50_000_000, 48_765_432.1),
  },
  {
    label: "Long plan name",
    plan: "Enterprise Plus (annual, billed yearly)",
    balance: balance(25_000, 3_210.5),
  },
  {
    label: "Very large, with the link",
    balance: balance(50_000_000, 12_345_678.9),
    upgrade: true,
  },
  { label: "A sliver used", balance: balance(500, 0.004) },
  { label: "Fractional grant", balance: balance(3.5, 1.25) },
  {
    label: "Admin with huge usage",
    balance: balance(500, 9_876_543.21),
    unlimited: true,
  },
];

/** The sidebar footer's width and background (16rem, 12px padding). */
function SidebarColumn({ children }: { children: ReactNode }) {
  return (
    <div className="w-64 rounded-2xl bg-sidebar px-3 py-3 text-sidebar-foreground">
      {children}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function CardsStory({ cases }: { cases: Case[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-6">
      {cases.map((item) => (
        <Labeled key={item.label} label={item.label}>
          <SidebarColumn>
            <CreditMeter
              plan={item.plan ?? "Free"}
              unlimited={item.unlimited}
              action={actionOf(item)}
              {...item.balance}
            />
          </SidebarColumn>
        </Labeled>
      ))}
    </div>
  );
}

function CompactStory({ cases }: { cases: Case[] }) {
  return (
    <div className="flex flex-wrap gap-6">
      {cases.map((item) => (
        <Labeled key={item.label} label={item.label}>
          <div className="flex w-12 justify-center rounded-2xl bg-sidebar py-2">
            <CreditMeterCompact
              plan={item.plan ?? "Free"}
              unlimited={item.unlimited}
              {...item.balance}
            />
          </div>
        </Labeled>
      ))}
    </div>
  );
}

// A turn ends every 1.6s and charges a few credits: the bar eases to its new
// width, turns warning at 80% and danger at zero, then the story starts over.
function LiveStory() {
  const [used, setUsed] = useState(300);
  useEffect(() => {
    const timer = setInterval(
      () => setUsed((value) => (value >= 500 ? 300 : value + 37.25)),
      1600,
    );
    return () => clearInterval(timer);
  }, []);
  const live = balance(500, Math.min(used, 512));
  return (
    <div className="flex items-start gap-6">
      <SidebarColumn>
        <CreditMeter plan="Free" {...live} />
      </SidebarColumn>
      <div className="flex w-12 justify-center rounded-2xl bg-sidebar py-2">
        <CreditMeterCompact plan="Free" {...live} />
      </div>
    </div>
  );
}

function LoadingStory() {
  return (
    <div className="flex items-start gap-6">
      <Labeled label="Skeleton">
        <SidebarColumn>
          <CreditMeterSkeleton />
        </SidebarColumn>
      </Labeled>
      <Labeled label="Loaded">
        <SidebarColumn>
          <CreditMeter plan="Free" {...balance(500, 320)} />
        </SidebarColumn>
      </Labeled>
      <Labeled label="Rail">
        <div className="flex w-12 flex-col items-center gap-1 rounded-2xl bg-sidebar py-2">
          <CreditMeterCompactSkeleton />
          <CreditMeterCompact plan="Free" {...balance(500, 320)} />
        </div>
      </Labeled>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The plan and its credits at the foot of the sidebar, above the account menu: a card with a bar when the sidebar is open (and in the phone sheet), a ring with a tooltip in the collapsed rail. Warns in words from 80% used; says 'Out of credits' at zero; an admin's meter says it is not limited. Credits only, never dollars or tokens.",
  layout: "padded",
  stories: [
    {
      name: "States",
      description:
        "Normal, fresh, low, out of credits, overdrawn, zero grant, admin.",
      render: () => <CardsStory cases={CASES} />,
    },
    {
      name: "Collapsed",
      description:
        "The ring for the icon rail. Hover or focus it for the figures; clicking it opens the sidebar.",
      render: () => <CompactStory cases={CASES} />,
    },
    {
      name: "Live",
      description:
        "The bar eases to each new balance (not with reduced motion).",
      render: LiveStory,
    },
    {
      name: "Worst case",
      description:
        "Millions of credits, a long plan name, a sliver, a fractional grant.",
      render: () => (
        <div className="flex flex-col gap-8">
          <CardsStory cases={WORST_CASES} />
          <CompactStory cases={WORST_CASES} />
        </div>
      ),
    },
    {
      name: "Loading",
      description: "The skeletons are exactly the size of what replaces them.",
      render: LoadingStory,
    },
  ],
};

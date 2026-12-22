import {
  AdminReferralPeople,
  AdminReferralStats,
} from "@/components/admin/admin-referrals";
import type { StoryFile } from "@/components/storyboard/types";
import type { AdminReferralRow } from "@/lib/admin/referrals";
import {
  ADMIN_NOW,
  demoRows,
  fakeReferralHandlers,
  worstRows,
} from "@/stories/admin-fixtures";

const people = [...demoRows, ...worstRows].map(({ id, name, email }) => ({
  id,
  name,
  email,
}));

const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) =>
  new Date(new Date(ADMIN_NOW).getTime() + days * DAY);

const STATES: Partial<AdminReferralRow>[] = [
  { status: "review", flags: ["same-network", "same-customer", "cap"] },
  { status: "held", dueAt: at(5) },
  { status: "joined" },
  { status: "rewarded" },
  { status: "void", voidReason: "refunded" },
  { status: "void", voidReason: "deleted", invitee: null },
  { status: "rewarded", referrer: null },
];

const rows: AdminReferralRow[] = STATES.map((state, index) => ({
  id: `01a27465-0000-7000-8000-00000000000${index}`,
  status: "joined",
  flags: [],
  voidReason: null,
  createdAt: at(-index),
  dueAt: null,
  referrer: people[(index * 3) % people.length] ?? null,
  invitee: people[(index * 2 + 1) % people.length] ?? null,
  ...state,
}));

const figures = {
  firstDay: "2026-01-01",
  lastDay: "2026-12-31",
  opened: 1840,
  joined: 212,
  converted: 38,
  others: 4210,
  othersConverted: 310,
  creditMicros: 36_500_000_000,
  costNanoUsd: 208_571_428_571,
  revenueCents: 184_000,
  topInviters: people.slice(0, 5).map((person, index) => ({
    ...person,
    joined: 21 - index * 4,
    converted: 9 - index * 2,
  })),
};

function People({ rows: shown }: { rows: AdminReferralRow[] }) {
  return (
    <AdminReferralPeople
      list={{
        rows: shown,
        total: shown.length,
        inReview: shown.length > 0 ? 1 : 0,
        page: 1,
        pageSize: 25,
        pageCount: 1,
      }}
      filters={{ page: 1, pageSize: 25 }}
      handlers={fakeReferralHandlers()}
      hrefWith={(params) => `?${params}`}
      onChange={() => undefined}
    />
  );
}

export const stories: StoryFile = {
  description:
    "The referrals page of the admin area: the figures over a range, who invites the most, and everyone who came through a referral. A reward waiting for a decision can be approved or rejected (the password is `admin`).",
  layout: "padded",
  stories: [
    { name: "Figures", render: () => <AdminReferralStats figures={figures} /> },
    {
      name: "Figures, none yet",
      render: () => (
        <AdminReferralStats
          figures={{
            ...figures,
            opened: 0,
            joined: 0,
            converted: 0,
            others: 0,
            othersConverted: 0,
            creditMicros: 0,
            costNanoUsd: 0,
            revenueCents: 0,
            topInviters: [],
          }}
        />
      ),
    },
    { name: "People", render: () => <People rows={rows} /> },
    { name: "People, none", render: () => <People rows={[]} /> },
  ],
};

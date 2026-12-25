import type { AdminCancellations } from "@/lib/admin/cancellations";
import type {
  AdminRevenue,
  RetentionCohort,
  RevenueHeadline,
  RevenuePeriod,
} from "@/lib/admin/revenue";
import { revenueWindow, windowDays } from "@/lib/admin/revenue-math";
import { ADMIN_NOW } from "./admin-fixtures";

/*
 * Revenue page fixtures: a young app growing month on month, the worst
 * case (huge numbers, a shrinking month, heavy churn, margin below zero)
 * and an app with paid plans on and nobody paying yet.
 */

// The default range: the last 12 months, by month.
const WINDOW = revenueWindow({ preset: "12m" }, ADMIN_NOW);
const STARTS = WINDOW.starts.map((start) => start.toISOString().slice(0, 10));
const MONTHS = STARTS.map((start) => start.slice(0, 7));
const window: AdminRevenue["window"] = {
  firstDay: WINDOW.firstDay,
  lastDay: WINDOW.lastDay,
  days: windowDays(WINDOW),
  bucket: WINDOW.bucket,
  current: true,
};

/** Twelve months from movements; MRR carried from one month to the next. */
function monthsFrom(
  moves: readonly {
    new: number;
    expansion?: number;
    reactivation?: number;
    contraction?: number;
    churn?: number;
    newSubscribers: number;
    churned?: number;
    reactivated?: number;
  }[],
  start = { mrr: 0, subscribers: 0 },
): RevenuePeriod[] {
  let mrr = start.mrr;
  let subscribers = start.subscribers;
  return STARTS.map((start, index) => {
    const move = moves[index] ?? { new: 0, newSubscribers: 0 };
    const startMrrCents = mrr;
    const startSubscribers = subscribers;
    mrr +=
      move.new +
      (move.expansion ?? 0) +
      (move.reactivation ?? 0) -
      (move.contraction ?? 0) -
      (move.churn ?? 0);
    subscribers +=
      move.newSubscribers + (move.reactivated ?? 0) - (move.churned ?? 0);
    return {
      start,
      startMrrCents,
      startSubscribers,
      mrrCents: mrr,
      subscribers,
      newCents: move.new,
      expansionCents: move.expansion ?? 0,
      reactivationCents: move.reactivation ?? 0,
      contractionCents: move.contraction ?? 0,
      churnCents: move.churn ?? 0,
      newSubscribers: move.newSubscribers,
      reactivatedSubscribers: move.reactivated ?? 0,
      churnedSubscribers: move.churned ?? 0,
    };
  });
}

const demoMonths = monthsFrom([
  { new: 0, newSubscribers: 0 },
  { new: 0, newSubscribers: 0 },
  { new: 8000, newSubscribers: 4 },
  { new: 26_000, newSubscribers: 9, churn: 2000, churned: 1 },
  { new: 42_000, newSubscribers: 14, expansion: 8000, churn: 4000, churned: 2 },
  {
    new: 51_000,
    newSubscribers: 17,
    expansion: 18_000,
    contraction: 8000,
    churn: 6000,
    churned: 3,
  },
  {
    new: 64_000,
    newSubscribers: 21,
    expansion: 20_000,
    reactivation: 2000,
    reactivated: 1,
    contraction: 10_000,
    churn: 12_000,
    churned: 5,
  },
  {
    new: 78_000,
    newSubscribers: 24,
    expansion: 26_000,
    reactivation: 4000,
    reactivated: 2,
    contraction: 8000,
    churn: 14_000,
    churned: 6,
  },
  {
    new: 70_000,
    newSubscribers: 22,
    expansion: 30_000,
    reactivation: 2000,
    reactivated: 1,
    contraction: 12_000,
    churn: 22_000,
    churned: 8,
  },
  {
    new: 96_000,
    newSubscribers: 30,
    expansion: 36_000,
    reactivation: 6000,
    reactivated: 2,
    contraction: 16_000,
    churn: 20_000,
    churned: 7,
  },
  {
    new: 110_000,
    newSubscribers: 33,
    expansion: 40_000,
    reactivation: 4000,
    reactivated: 2,
    contraction: 18_000,
    churn: 26_000,
    churned: 9,
  },
  {
    new: 52_000,
    newSubscribers: 16,
    expansion: 18_000,
    contraction: 6000,
    churn: 8000,
    churned: 3,
  },
]);

function cohort(
  month: string,
  size: number,
  startMrrCents: number,
  kept: readonly number[],
  revenueKept: readonly number[],
): RetentionCohort {
  return {
    month,
    size,
    startMrrCents,
    cells: kept.map((share, offset) => ({
      offset,
      subscribers: Math.round(size * share),
      mrrCents: Math.round(startMrrCents * (revenueKept[offset] ?? share)),
    })),
  };
}

const at = (index: number) => MONTHS[index] ?? "2026-01";

const demoCohorts: RetentionCohort[] = [
  cohort(
    at(2),
    4,
    8000,
    [1, 1, 0.75, 0.75, 0.75, 0.75, 0.75, 0.5, 0.5, 0.5],
    [1, 1.25, 1, 1.25, 1.5, 1.5, 1.5, 1.25, 1.25, 1.25],
  ),
  cohort(
    at(3),
    9,
    26_000,
    [1, 0.89, 0.89, 0.78, 0.78, 0.78, 0.67, 0.67, 0.67],
    [1, 0.92, 1.08, 1.0, 1.15, 1.15, 1.0, 1.04, 1.04],
  ),
  cohort(
    at(4),
    14,
    42_000,
    [1, 0.93, 0.86, 0.79, 0.79, 0.71, 0.71, 0.71],
    [1, 0.95, 1.02, 0.98, 1.05, 0.98, 1.02, 1.05],
  ),
  cohort(
    at(5),
    17,
    51_000,
    [1, 0.94, 0.82, 0.82, 0.76, 0.76, 0.71],
    [1, 1.0, 0.94, 1.02, 0.96, 1.0, 0.98],
  ),
  cohort(
    at(6),
    21,
    64_000,
    [1, 0.9, 0.86, 0.81, 0.76, 0.76],
    [1, 0.94, 0.97, 0.94, 0.91, 0.94],
  ),
  cohort(
    at(7),
    24,
    78_000,
    [1, 0.92, 0.83, 0.79, 0.75],
    [1, 0.96, 0.9, 0.92, 0.9],
  ),
  cohort(at(8), 22, 70_000, [1, 0.86, 0.82, 0.77], [1, 0.9, 0.93, 0.88]),
  cohort(at(9), 30, 96_000, [1, 0.9, 0.83], [1, 0.95, 0.91]),
  cohort(at(10), 33, 110_000, [1, 0.88], [1, 0.93]),
  cohort(at(11), 16, 52_000, [1], [1]),
];

const lastDemo = demoMonths.at(-1);
const firstDemo = demoMonths[0];
const demoMrr = lastDemo?.mrrCents ?? 0;
const demoSubscribers = lastDemo?.subscribers ?? 0;

export const demoRevenue: AdminRevenue = {
  window,
  mrrCents: demoMrr,
  subscribers: demoSubscribers,
  start: {
    mrrCents: firstDemo?.startMrrCents ?? 0,
    subscribers: firstDemo?.startSubscribers ?? 0,
  },
  periods: demoMonths,
  retention: { since: `${at(2)}-01`, net: 1.25, gross: 0.5 },
  conversion: { signups: 1240, paid: 52 },
  conversionCohorts: MONTHS.slice(2).map((month, index) => ({
    month,
    signups: 180 + index * 70,
    matured: index === 9 ? 0 : 180 + index * 70,
    paidWithin30d: index === 9 ? 0 : Math.round((180 + index * 70) * 0.037),
    paid: Math.round((180 + index * 70) * (0.065 - index * 0.004)),
  })),
  retentionCohorts: demoCohorts,
  plans: [
    {
      plan: "plus",
      interval: "month",
      subscribers: 121,
      mrrCents: 242_000,
      costNanoUsd: 698_400_000_000,
      subscribersInRange: 128,
    },
    {
      plan: "plus",
      interval: "year",
      subscribers: 38,
      mrrCents: 63_346,
      costNanoUsd: 171_000_000_000,
      subscribersInRange: 38,
    },
    {
      plan: "pro",
      interval: "month",
      subscribers: 24,
      mrrCents: 240_000,
      costNanoUsd: 1_310_000_000_000,
      subscribersInRange: 26,
    },
    {
      plan: "pro",
      interval: "year",
      subscribers: 6,
      mrrCents: 50_004,
      costNanoUsd: 318_000_000_000,
      subscribersInRange: 6,
    },
    {
      plan: "max",
      interval: "month",
      subscribers: 9,
      mrrCents: 180_000,
      costNanoUsd: 1_402_000_000_000,
      subscribersInRange: 10,
    },
  ],
  totals: {
    revenueCents: 760_000,
    packCents: 18_000,
    packOrders: 11,
    costNanoUsd: 4_516_000_000_000,
    freeCostNanoUsd: 616_600_000_000,
  },
  atRisk: {
    canceling: { subscribers: 6, mrrCents: 22_000 },
    paymentFailing: { subscribers: 2, mrrCents: 12_000 },
    pendingChanges: { subscribers: 3, mrrChangeCents: -16_000 },
  },
};

const worstMonths = monthsFrom(
  MONTHS.map((_, index) => ({
    new: 9_800_000 + index * 1_000_000,
    newSubscribers: 4900 + index * 400,
    expansion: 2_300_000,
    reactivation: 450_000,
    reactivated: 220,
    contraction: 3_900_000,
    churn: index === MONTHS.length - 1 ? 31_000_000 : 6_100_000,
    churned: index === MONTHS.length - 1 ? 15_000 : 3000,
  })),
  { mrr: 98_000_000, subscribers: 48_000 },
);

const lastWorst = worstMonths.at(-1);

export const worstRevenue: AdminRevenue = {
  window,
  mrrCents: lastWorst?.mrrCents ?? 0,
  subscribers: lastWorst?.subscribers ?? 0,
  start: { mrrCents: 98_000_000, subscribers: 48_000 },
  periods: worstMonths,
  retention: { since: WINDOW.firstDay, net: 0.41, gross: 0.33 },
  conversion: { signups: 1_204_331, paid: 2 },
  conversionCohorts: MONTHS.map((month) => ({
    month,
    signups: 1_204_331,
    matured: 1_204_331,
    paidWithin30d: 2,
    paid: 9,
  })),
  retentionCohorts: MONTHS.map((month, index) =>
    cohort(
      month,
      48_221,
      98_765_432,
      Array.from({ length: MONTHS.length - index }, (_, offset) =>
        offset === 0 ? 1 : 0.6 ** offset,
      ),
      Array.from({ length: MONTHS.length - index }, (_, offset) =>
        offset === 0 ? 1 : 2.4 - offset * 0.3,
      ),
    ),
  ),
  plans: (["plus", "pro", "max"] as const).flatMap((plan) =>
    (["month", "year"] as const).map((interval) => ({
      plan,
      interval,
      subscribers: 18_402,
      mrrCents: 98_765_432,
      costNanoUsd: 987_654_321_000_000,
      subscribersInRange: 19_001,
    })),
  ),
  totals: {
    revenueCents: 120_000_000,
    packCents: 4_400_000,
    packOrders: 21_890,
    costNanoUsd: 2_345_678_901_000_000,
    freeCostNanoUsd: 987_654_321_000_000,
  },
  atRisk: {
    canceling: { subscribers: 12_345, mrrCents: 24_690_000 },
    paymentFailing: { subscribers: 4321, mrrCents: 8_642_000 },
    pendingChanges: { subscribers: 999, mrrChangeCents: -1_998_000 },
  },
};

export const emptyRevenue: AdminRevenue = {
  window,
  mrrCents: 0,
  subscribers: 0,
  start: { mrrCents: 0, subscribers: 0 },
  periods: monthsFrom([]),
  retention: null,
  conversion: { signups: 0, paid: 0 },
  conversionCohorts: [],
  retentionCohorts: [],
  plans: [],
  totals: {
    revenueCents: 0,
    packCents: 0,
    packOrders: 0,
    costNanoUsd: 0,
    freeCostNanoUsd: 0,
  },
  atRisk: {
    canceling: { subscribers: 0, mrrCents: 0 },
    paymentFailing: { subscribers: 0, mrrCents: 0 },
    pendingChanges: { subscribers: 0, mrrChangeCents: 0 },
  },
};

export const demoRevenueHeadline: RevenueHeadline = {
  mrrCents: demoRevenue.mrrCents,
  subscribers: demoRevenue.subscribers,
  previous: { mrrCents: 676_000, subscribers: 168 },
};

/** A past quarter, by week: nothing "at risk" (that is about now). */
export const pastQuarterRevenue: AdminRevenue = (() => {
  const past = revenueWindow(
    { from: "2026-07-01", to: "2026-09-30" },
    ADMIN_NOW,
  );
  const starts = past.starts.map((start) => start.toISOString().slice(0, 10));
  let mrr = 180_000;
  let subscribers = 62;
  const periods = starts.map((start, index): RevenuePeriod => {
    const gained = 14_000 + (index % 4) * 4000;
    const lost = 6000 + (index % 3) * 3000;
    const period: RevenuePeriod = {
      start,
      startMrrCents: mrr,
      startSubscribers: subscribers,
      mrrCents: mrr + gained - lost,
      subscribers: subscribers + 4 - 2,
      newCents: gained - 2000,
      expansionCents: 2000,
      reactivationCents: 0,
      contractionCents: 1000,
      churnCents: lost - 1000,
      newSubscribers: 4,
      reactivatedSubscribers: 0,
      churnedSubscribers: 2,
    };
    mrr = period.mrrCents;
    subscribers = period.subscribers;
    return period;
  });
  return {
    ...demoRevenue,
    window: {
      firstDay: past.firstDay,
      lastDay: past.lastDay,
      days: windowDays(past),
      bucket: past.bucket,
      current: false,
    },
    mrrCents: mrr,
    subscribers,
    start: { mrrCents: 180_000, subscribers: 62 },
    periods,
    retention: { since: past.firstDay, net: 1.08, gross: 0.86 },
    conversionCohorts: demoRevenue.conversionCohorts.slice(4, 7),
    retentionCohorts: demoRevenue.retentionCohorts.slice(2, 5),
    atRisk: null,
  };
})();

const person = (id: number, name: string, email: string) => ({
  id: `01a27465-0000-7000-8000-${String(id).padStart(12, "0")}`,
  name,
  email,
});

export const demoCancellations: AdminCancellations = {
  reasons: [
    { reason: "price", count: 7 },
    { reason: "features", count: 4 },
    { reason: "unused", count: 2 },
  ],
  rows: [
    {
      id: "c1",
      user: person(901, "Ada Lovelace", "ada@engine.example"),
      plan: "pro",
      interval: "month",
      reasons: ["price", "features"],
      comment: "I need shared folders for my team before I can justify this.",
      createdAt: new Date("2026-12-12T09:00:00Z"),
      resumed: false,
    },
    {
      id: "c2",
      user: person(902, "Alan Turing", "alan@bletchley.example"),
      plan: "plus",
      interval: "year",
      reasons: ["unused"],
      comment: null,
      createdAt: new Date("2026-12-08T09:00:00Z"),
      resumed: true,
    },
    {
      id: "c3",
      user: person(903, "Mary Shelley", "mary@geneva.example"),
      plan: "plus",
      interval: "month",
      reasons: [],
      comment: "Only needed it for one project. Thanks!",
      createdAt: new Date("2026-12-01T09:00:00Z"),
      resumed: false,
    },
  ],
  total: 13,
  page: 1,
  pageSize: 10,
  pageCount: 2,
};

export const worstCancellations: AdminCancellations = {
  reasons: [
    { reason: "price", count: 128_400 },
    { reason: "unused", count: 96_310 },
    { reason: "quality", count: 41_007 },
    { reason: "features", count: 12_034 },
    { reason: "reliability", count: 908 },
    { reason: "usability", count: 1 },
  ],
  rows: [
    {
      id: "w1",
      user: person(
        911,
        "Hubert Blaine Wolfeschlegelsteinhausenbergerdorff Senior of Philadelphia",
        "hubert.blaine.wolfeschlegelsteinhausenbergerdorff.senior@a-very-long-company-name.example",
      ),
      plan: "max",
      interval: "year",
      reasons: [
        "price",
        "unused",
        "quality",
        "features",
        "reliability",
        "usability",
      ],
      comment: `${"Pneumonoultramicroscopicsilicovolcanoconiosis".repeat(6)}\n\nদাম অনেক বেশি 😤\n${"It never remembers what I said. ".repeat(20)}`,
      createdAt: new Date("2026-12-12T09:00:00Z"),
      resumed: true,
    },
    {
      id: "w2",
      user: person(912, "", "x@y.example"),
      plan: "plus",
      interval: "month",
      reasons: [],
      comment: "k",
      createdAt: new Date("2026-12-01T09:00:00Z"),
      resumed: false,
    },
  ],
  total: 279_000,
  page: 14_000,
  pageSize: 10,
  pageCount: 27_900,
};

export const emptyCancellations: AdminCancellations = {
  reasons: [],
  rows: [],
  total: 0,
  page: 1,
  pageSize: 10,
  pageCount: 1,
};

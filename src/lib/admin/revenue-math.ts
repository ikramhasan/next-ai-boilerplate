import { DEFAULT_REVENUE_PRESET, type RevenueRange } from "./filters";

/*
 * The revenue page's arithmetic (`revenue.ts` reads the numbers, this
 * resolves the range and derives the rates). Pure and client-safe.
 * Definitions follow the usual SaaS ones (ChartMogul's):
 *
 * - MRR movements: new (a first payment), expansion (pays more),
 *   reactivation (paid before, came back), contraction (pays less, still
 *   pays), churn (stopped paying).
 * - Net new MRR = new + expansion + reactivation − contraction − churn.
 * - Churn is a monthly rate whatever the range: subscribers lost in it ÷
 *   the average subscribers, scaled to 30 days. Revenue churn (gross MRR
 *   churn) the same with contraction + churn ÷ the average MRR.
 * - Quick ratio = (new + expansion + reactivation) ÷ (contraction + churn).
 * - Gross margin = (revenue − AI cost) ÷ revenue.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A range of up to this many days is drawn by day, then by week. */
const DAILY_UP_TO_DAYS = 45;
const WEEKLY_UP_TO_DAYS = 200;
/** The furthest back a range reaches (whole UTC months). */
export const MAX_REVENUE_MONTHS = 120;

/** The start of the UTC month `offset` months from `date`'s. */
export function utcMonthStart(date: Date, offset = 0): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1),
  );
}

function utcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** `YYYY-MM-DD` of a date's UTC day. */
export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type RevenueBucket = "day" | "week" | "month";

export interface RevenueWindow {
  /** `[from, to)`; `to` is now when the range reaches today. */
  from: Date;
  to: Date;
  /** The range's first and last UTC days, inclusive (`YYYY-MM-DD`). */
  firstDay: string;
  lastDay: string;
  /** The range reaches today: "now" figures (what is at risk) apply. */
  current: boolean;
  bucket: RevenueBucket;
  /** Each bucket's start, oldest first; the first is `from`. */
  starts: Date[];
}

function presetStart(
  preset: Exclude<RevenueRange, { from: string }>["preset"],
  now: Date,
  endOfToday: Date,
  earliest: Date | null,
): Date {
  switch (preset) {
    case "30d":
      return new Date(endOfToday.getTime() - 30 * DAY_MS);
    case "90d":
      return new Date(endOfToday.getTime() - 90 * DAY_MS);
    case "ytd":
      return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    case "all":
      // From the month of the first paid month or account, else a year.
      return earliest ? utcMonthStart(earliest) : utcMonthStart(now, -11);
    default:
      return utcMonthStart(now, -11);
  }
}

/**
 * A range as the window the figures cover, never past now nor further
 * back than `MAX_REVENUE_MONTHS`, with its buckets: days, weeks or
 * months by its length (months follow the calendar after the first).
 * `earliest` is the first data there is, for "all time".
 */
export function revenueWindow(
  range: RevenueRange,
  now: Date,
  earliest: Date | null = null,
): RevenueWindow {
  const endOfToday = new Date(utcDay(now).getTime() + DAY_MS);
  const floor = utcMonthStart(now, -(MAX_REVENUE_MONTHS - 1));
  let from: Date;
  let end: Date;
  if ("from" in range) {
    from = new Date(`${range.from}T00:00:00Z`);
    end = new Date(new Date(`${range.to}T00:00:00Z`).getTime() + DAY_MS);
  } else {
    from = presetStart(
      range.preset ?? DEFAULT_REVENUE_PRESET,
      now,
      endOfToday,
      earliest,
    );
    end = endOfToday;
  }
  end = new Date(Math.min(end.getTime(), endOfToday.getTime()));
  from = new Date(
    Math.min(Math.max(from.getTime(), floor.getTime()), end.getTime() - DAY_MS),
  );
  const to = new Date(Math.min(end.getTime(), now.getTime()));
  const days = Math.round((end.getTime() - from.getTime()) / DAY_MS);
  let bucket: RevenueBucket = "month";
  if (days <= DAILY_UP_TO_DAYS) {
    bucket = "day";
  } else if (days <= WEEKLY_UP_TO_DAYS) {
    bucket = "week";
  }
  const starts: Date[] = [from];
  for (;;) {
    const last = starts.at(-1) ?? from;
    let next: Date;
    if (bucket === "month") {
      next = utcMonthStart(last, 1);
    } else {
      next = new Date(last.getTime() + (bucket === "day" ? 1 : 7) * DAY_MS);
    }
    if (next >= to) {
      break;
    }
    starts.push(next);
  }
  return {
    from,
    to,
    firstDay: dayKey(from),
    lastDay: dayKey(new Date(end.getTime() - DAY_MS)),
    current: end.getTime() >= endOfToday.getTime(),
    bucket,
    starts,
  };
}

/** The range's length in days (to now, for one that reaches today). */
export function windowDays(window: { from: Date; to: Date }): number {
  return (window.to.getTime() - window.from.getTime()) / DAY_MS;
}

export interface PeriodMovements {
  startMrrCents: number;
  startSubscribers: number;
  newCents: number;
  expansionCents: number;
  reactivationCents: number;
  contractionCents: number;
  churnCents: number;
  newSubscribers: number;
  churnedSubscribers: number;
}

export function netNewMrr(period: PeriodMovements): number {
  return (
    period.newCents +
    period.expansionCents +
    period.reactivationCents -
    period.contractionCents -
    period.churnCents
  );
}

/** Every period's movements added up (the range's). */
export function totalMovements(
  periods: readonly PeriodMovements[],
): PeriodMovements {
  const first = periods[0];
  const total: PeriodMovements = {
    startMrrCents: first?.startMrrCents ?? 0,
    startSubscribers: first?.startSubscribers ?? 0,
    newCents: 0,
    expansionCents: 0,
    reactivationCents: 0,
    contractionCents: 0,
    churnCents: 0,
    newSubscribers: 0,
    churnedSubscribers: 0,
  };
  for (const period of periods) {
    total.newCents += period.newCents;
    total.expansionCents += period.expansionCents;
    total.reactivationCents += period.reactivationCents;
    total.contractionCents += period.contractionCents;
    total.churnCents += period.churnCents;
    total.newSubscribers += period.newSubscribers;
    total.churnedSubscribers += period.churnedSubscribers;
  }
  return total;
}

/**
 * Churn as a monthly rate over a range of `days`: what was lost ÷ the
 * average at the periods' starts, scaled to 30 days. Null when nobody
 * paid in the range.
 */
export function monthlyChurn(
  periods: readonly PeriodMovements[],
  days: number,
): { subscribers: number | null; revenue: number | null } {
  if (periods.length === 0 || days <= 0) {
    return { subscribers: null, revenue: null };
  }
  const average = (pick: (period: PeriodMovements) => number) =>
    periods.reduce((sum, period) => sum + pick(period), 0) / periods.length;
  const subscribers = average((period) => period.startSubscribers);
  const mrr = average((period) => period.startMrrCents);
  const total = totalMovements(periods);
  const scale = 30 / days;
  return {
    subscribers:
      subscribers > 0 ? (total.churnedSubscribers / subscribers) * scale : null,
    revenue:
      mrr > 0
        ? ((total.contractionCents + total.churnCents) / mrr) * scale
        : null,
  };
}

/** Null when nothing was lost (the ratio is unbounded). */
export function quickRatio(period: PeriodMovements): number | null {
  const lost = period.contractionCents + period.churnCents;
  if (lost <= 0) {
    return null;
  }
  return (
    (period.newCents + period.expansionCents + period.reactivationCents) / lost
  );
}

/** Average MRR per subscriber, in cents; null without subscribers. */
export function revenuePerSubscriber(
  mrrCents: number,
  subscribers: number,
): number | null {
  return subscribers > 0 ? mrrCents / subscribers : null;
}

const NANO_USD_PER_CENT = 10_000_000;

/** Gross margin after AI cost; null without revenue. */
export function grossMargin(
  revenueCents: number,
  costNanoUsd: number,
): number | null {
  if (revenueCents <= 0) {
    return null;
  }
  const revenueNano = revenueCents * NANO_USD_PER_CENT;
  return (revenueNano - costNanoUsd) / revenueNano;
}

/** A share, or null when the whole is zero. */
export function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

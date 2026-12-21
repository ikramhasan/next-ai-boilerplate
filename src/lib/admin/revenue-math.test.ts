import { describe, expect, it } from "vitest";
import {
  dayKey,
  grossMargin,
  MAX_REVENUE_MONTHS,
  monthlyChurn,
  netNewMrr,
  type PeriodMovements,
  quickRatio,
  revenuePerSubscriber,
  revenueWindow,
  totalMovements,
  utcMonthStart,
  windowDays,
} from "./revenue-math";

const NOW = new Date("2026-12-21T15:00:00Z");

const period: PeriodMovements = {
  startMrrCents: 100_000,
  startSubscribers: 50,
  newCents: 12_000,
  expansionCents: 4000,
  reactivationCents: 2000,
  contractionCents: 3000,
  churnCents: 5000,
  newSubscribers: 6,
  churnedSubscribers: 2,
};

describe("revenueWindow", () => {
  it("is the last 12 calendar months by month by default, up to now", () => {
    const window = revenueWindow({ preset: "12m" }, NOW);
    expect(window.from).toEqual(new Date("2026-01-01T00:00:00Z"));
    expect(window.to).toEqual(NOW);
    expect(window).toMatchObject({
      firstDay: "2026-01-01",
      lastDay: "2026-12-21",
      bucket: "month",
      current: true,
    });
    expect(window.starts.map(dayKey)).toHaveLength(12);
    expect(dayKey(window.starts.at(-1) ?? NOW)).toBe("2026-12-01");
  });

  it("draws 30 days by day and 90 by week", () => {
    const month = revenueWindow({ preset: "30d" }, NOW);
    expect(month).toMatchObject({ firstDay: "2026-11-22", bucket: "day" });
    expect(month.starts).toHaveLength(30);
    const quarter = revenueWindow({ preset: "90d" }, NOW);
    expect(quarter).toMatchObject({ firstDay: "2026-09-23", bucket: "week" });
    expect(quarter.starts).toHaveLength(13);
  });

  it("starts the year on January 1, and all time at the first data", () => {
    expect(revenueWindow({ preset: "ytd" }, NOW).firstDay).toBe("2026-01-01");
    expect(
      revenueWindow({ preset: "all" }, NOW, new Date("2024-05-17T08:00:00Z"))
        .firstDay,
    ).toBe("2024-05-01");
    // Nothing yet: a year.
    expect(revenueWindow({ preset: "all" }, NOW, null).firstDay).toBe(
      "2026-01-01",
    );
  });

  it("covers a past range's days whole, with nothing about now", () => {
    const window = revenueWindow({ from: "2026-07-01", to: "2026-09-30" }, NOW);
    expect(window.from).toEqual(new Date("2026-07-01T00:00:00Z"));
    expect(window.to).toEqual(new Date("2026-10-01T00:00:00Z"));
    expect(window).toMatchObject({
      lastDay: "2026-09-30",
      bucket: "week",
      current: false,
    });
    expect(windowDays(window)).toBe(92);
  });

  it("ends a custom range at now, and never reaches past the limit", () => {
    const future = revenueWindow({ from: "2026-12-01", to: "2027-03-01" }, NOW);
    expect(future).toMatchObject({ lastDay: "2026-12-21", current: true });
    expect(future.to).toEqual(NOW);
    const ancient = revenueWindow(
      { from: "1999-01-01", to: "2026-12-21" },
      NOW,
    );
    expect(ancient.from).toEqual(utcMonthStart(NOW, -(MAX_REVENUE_MONTHS - 1)));
    expect(ancient.starts).toHaveLength(MAX_REVENUE_MONTHS);
  });

  it("keeps one day for a range that starts today or later", () => {
    const today = revenueWindow({ from: "2027-01-05", to: "2027-01-09" }, NOW);
    expect(today).toMatchObject({
      firstDay: "2026-12-21",
      lastDay: "2026-12-21",
      bucket: "day",
    });
    expect(today.starts).toHaveLength(1);
  });
});

describe("rates", () => {
  it("net new MRR adds the gains and takes the losses", () => {
    expect(netNewMrr(period)).toBe(12_000 + 4000 + 2000 - 3000 - 5000);
  });

  it("adds periods up, from the first one's start", () => {
    const total = totalMovements([
      period,
      { ...period, startMrrCents: 1, startSubscribers: 1 },
    ]);
    expect(total).toMatchObject({
      startMrrCents: 100_000,
      startSubscribers: 50,
      newCents: 24_000,
      churnedSubscribers: 4,
    });
  });

  it("churn is monthly whatever the range: lost ÷ average, scaled to 30 days", () => {
    // Two periods over 60 days, 50 then 70 at their starts.
    const churn = monthlyChurn(
      [period, { ...period, startSubscribers: 70, startMrrCents: 140_000 }],
      60,
    );
    expect(churn.subscribers).toBeCloseTo((4 / 60) * 0.5);
    expect(churn.revenue).toBeCloseTo((16_000 / 120_000) * 0.5);
    expect(
      monthlyChurn([{ ...period, startSubscribers: 0, startMrrCents: 0 }], 30),
    ).toEqual({ subscribers: null, revenue: null });
    expect(monthlyChurn([], 30)).toEqual({ subscribers: null, revenue: null });
  });

  it("the quick ratio is gains over losses, unbounded without losses", () => {
    expect(quickRatio(period)).toBe(18_000 / 8000);
    expect(
      quickRatio({ ...period, contractionCents: 0, churnCents: 0 }),
    ).toBeNull();
  });

  it("revenue per subscriber needs subscribers", () => {
    expect(revenuePerSubscriber(10_000, 4)).toBe(2500);
    expect(revenuePerSubscriber(0, 0)).toBeNull();
  });

  it("gross margin is after AI cost, null without revenue", () => {
    // $100 of revenue, $25 of cost.
    expect(grossMargin(10_000, 25_000_000_000)).toBe(0.75);
    expect(grossMargin(10_000, 200_000_000_000)).toBe(-1);
    expect(grossMargin(0, 1)).toBeNull();
  });
});

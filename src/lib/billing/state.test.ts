import { describe, expect, it } from "vitest";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  addMonths,
  allowanceMonthAt,
  carryMicros,
  expiryMicros,
  firstGrantMicros,
  isLiveStatus,
  isPaidStatus,
  isPeriodRefunded,
  pendingChangeDue,
  planRateMicros,
  type SubscriptionSnapshot,
  topUpMicros,
  unusedMicros,
  viewState,
} from "./state";
import { SUBSCRIPTION_STATUSES } from "./types";

const C = MICRO_CREDITS_PER_CREDIT;
const at = (iso: string) => new Date(iso);
const DAY = 24 * 60 * 60 * 1000;

describe("statuses", () => {
  it("grants credits only while the period is paid for", () => {
    const paid = SUBSCRIPTION_STATUSES.filter(isPaidStatus);
    expect(paid).toEqual(["active", "trialing", "scheduled_cancel"]);
  });

  it("counts a subscription as the user's until it is cancelled", () => {
    const live = SUBSCRIPTION_STATUSES.filter(isLiveStatus);
    expect(live).toEqual([
      "active",
      "trialing",
      "scheduled_cancel",
      "past_due",
      "unpaid",
      "paused",
    ]);
  });

  it("treats a status it has never heard of as neither", () => {
    expect(isPaidStatus("something_new")).toBe(false);
    expect(isLiveStatus("something_new")).toBe(false);
  });

  it("describes a live subscription for the billing page", () => {
    expect(viewState("active")).toBe("active");
    expect(viewState("trialing")).toBe("active");
    expect(viewState("scheduled_cancel")).toBe("ending");
    expect(viewState("past_due")).toBe("payment-failed");
    expect(viewState("unpaid")).toBe("payment-failed");
    expect(viewState("paused")).toBe("paused");
  });
});

describe("addMonths", () => {
  it("keeps the day of the month", () => {
    expect(addMonths(at("2026-12-15T23:57:58.689Z"), 1)).toEqual(
      at("2027-01-15T23:57:58.689Z"),
    );
  });

  it("clamps to the end of a shorter month, from the anchor every time", () => {
    const anchor = at("2027-01-31T10:00:00.000Z");
    expect(addMonths(anchor, 1)).toEqual(at("2027-02-28T10:00:00.000Z"));
    // Not the 28th again: March has a 31st.
    expect(addMonths(anchor, 2)).toEqual(at("2027-03-31T10:00:00.000Z"));
    expect(addMonths(anchor, 3)).toEqual(at("2027-04-30T10:00:00.000Z"));
  });

  it("knows leap years", () => {
    expect(addMonths(at("2028-01-31T00:00:00.000Z"), 1)).toEqual(
      at("2028-02-29T00:00:00.000Z"),
    );
  });

  it("crosses the year", () => {
    expect(addMonths(at("2026-11-30T00:00:00.000Z"), 12)).toEqual(
      at("2027-11-30T00:00:00.000Z"),
    );
  });
});

describe("allowanceMonthAt", () => {
  const start = at("2026-12-15T23:59:55.848Z");

  it("is the whole period for a monthly subscription", () => {
    const end = at("2027-01-15T23:59:55.848Z");
    expect(allowanceMonthAt(start, end, "month", start)).toEqual({
      start,
      end,
    });
    expect(
      allowanceMonthAt(start, end, "month", new Date(end.getTime() - 1)),
    ).toEqual({ start, end });
  });

  it("is nothing outside the period", () => {
    const end = at("2027-01-15T23:59:55.848Z");
    expect(
      allowanceMonthAt(start, end, "month", new Date(start.getTime() - 1)),
    ).toBeNull();
    expect(allowanceMonthAt(start, end, "month", end)).toBeNull();
  });

  it("cuts a yearly period into twelve months that tile it exactly", () => {
    const end = at("2027-12-15T23:59:55.848Z");
    const months: { start: Date; end: Date }[] = [];
    let cursor = start;
    while (cursor < end) {
      const month = allowanceMonthAt(start, end, "year", cursor);
      if (!month) {
        throw new Error("a gap in the year");
      }
      expect(month.start).toEqual(cursor);
      months.push(month);
      cursor = month.end;
    }
    expect(months).toHaveLength(12);
    expect(months.at(-1)?.end).toEqual(end);
    // Every instant of the year belongs to exactly one month.
    for (let day = 0; day < 365; day += 1) {
      const now = new Date(start.getTime() + day * DAY);
      const month = allowanceMonthAt(start, end, "year", now);
      expect(month && now >= month.start && now < month.end).toBe(true);
    }
  });

  it("never makes a thirteenth month when the year runs a little long", () => {
    // The provider's "year" ending some hours after the calendar's.
    const end = at("2027-12-16T05:00:00.000Z");
    const last = allowanceMonthAt(
      start,
      end,
      "year",
      at("2027-12-16T01:00:00.000Z"),
    );
    expect(last).toEqual({ start: at("2027-11-15T23:59:55.848Z"), end });
  });

  it("stops at the period's end when the year runs short", () => {
    const end = at("2027-03-01T00:00:00.000Z");
    const last = allowanceMonthAt(
      start,
      end,
      "year",
      at("2027-02-20T00:00:00.000Z"),
    );
    expect(last).toEqual({ start: at("2027-02-15T23:59:55.848Z"), end });
    expect(allowanceMonthAt(start, end, "year", end)).toBeNull();
  });
});

describe("topUpMicros", () => {
  const month = {
    start: at("2027-01-01T00:00:00.000Z"),
    end: at("2027-01-31T00:00:00.000Z"),
  };
  const plus = planRateMicros("plus");
  const pro = planRateMicros("pro");

  it("adds the whole difference at the start of the month", () => {
    expect(
      topUpMicros({
        rateMicros: plus,
        newRateMicros: pro,
        month,
        now: month.start,
      }),
    ).toBe(8000 * C);
  });

  it("adds the difference for the part of the month still ahead", () => {
    expect(
      topUpMicros({
        rateMicros: plus,
        newRateMicros: pro,
        month,
        now: at("2027-01-16T00:00:00.000Z"),
      }),
    ).toBe(4000 * C);
  });

  it("rounds to whole credits", () => {
    const added = topUpMicros({
      rateMicros: plus,
      newRateMicros: pro,
      month,
      now: at("2027-01-01T00:17:00.000Z"),
    });
    expect(added % C).toBe(0);
    expect(added).toBeLessThan(8000 * C);
    expect(added).toBeGreaterThan(7990 * C);
  });

  it("adds nothing at the end, after it, or for a lower plan", () => {
    const args = { rateMicros: plus, newRateMicros: pro, month };
    expect(topUpMicros({ ...args, now: month.end })).toBe(0);
    expect(topUpMicros({ ...args, now: at("2027-03-01T00:00:00.000Z") })).toBe(
      0,
    );
    expect(
      topUpMicros({
        rateMicros: pro,
        newRateMicros: plus,
        month,
        now: month.start,
      }),
    ).toBe(0);
    expect(
      topUpMicros({
        rateMicros: pro,
        newRateMicros: pro,
        month,
        now: month.start,
      }),
    ).toBe(0);
  });
});

describe("unusedMicros", () => {
  const granted = 2000 * C;

  it("is what was granted minus what was used since", () => {
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: 0,
        usedBeforeMicros: 700 * C,
        usedNowMicros: 1200 * C,
      }),
    ).toBe(1500 * C);
  });

  it("leaves credits that do not expire alone: the month's go first", () => {
    // 300 sign-up credits before the month, 2,500 used in it: the month's
    // 2,000 are gone and 500 came from elsewhere; nothing to take back.
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: 300 * C,
        usedBeforeMicros: 0,
        usedNowMicros: 2500 * C,
      }),
    ).toBe(0);
    // Nothing used: the whole month goes back, the 300 stay.
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: 300 * C,
        usedBeforeMicros: 0,
        usedNowMicros: 0,
      }),
    ).toBe(granted);
  });

  it("pays a debt brought into the month before anything is left over", () => {
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: -300 * C,
        usedBeforeMicros: 5000 * C,
        usedNowMicros: 5100 * C,
      }),
    ).toBe(1600 * C);
  });

  it("never takes back more than was granted, nor less than nothing", () => {
    // Usage went down since the grant (a reserve settled lower).
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: 0,
        usedBeforeMicros: 900 * C,
        usedNowMicros: 400 * C,
      }),
    ).toBe(granted);
    expect(
      unusedMicros({
        grantedMicros: granted,
        baseMicros: -5000 * C,
        usedBeforeMicros: 0,
        usedNowMicros: 0,
      }),
    ).toBe(0);
  });

  it("leaves exactly the credits that do not expire, whatever was used", () => {
    // The balance once the month is closed: the credits the user had
    // before it, less only the usage the month's own credits (after
    // paying a debt) did not cover.
    for (const base of [-500, 0, 300]) {
      for (const used of [0, 1, 1499, 1500, 1999, 2000, 2001, 6000]) {
        const unused = unusedMicros({
          grantedMicros: granted,
          baseMicros: base * C,
          usedBeforeMicros: 0,
          usedNowMicros: used * C,
        });
        const after = base * C + granted - used * C - unused;
        const monthCovers = granted + Math.min(base * C, 0);
        const beyond = Math.max(used * C - monthCovers, 0);
        expect(after).toBe(Math.max(base * C, 0) - beyond);
      }
    }
  });
});

describe("carryMicros", () => {
  const month = {
    start: at("2027-01-01T00:00:00.000Z"),
    end: at("2027-01-31T00:00:00.000Z"),
  };
  const granted = 10_000 * C;

  it("carries everything used when the month had only begun", () => {
    expect(
      carryMicros({
        grantedMicros: granted,
        unusedMicros: 0,
        month,
        now: month.start,
      }),
    ).toBe(granted);
  });

  it("carries only what was used ahead of the time that passed", () => {
    // Half the month gone, 7,000 used: 5,000 were earned, 2,000 carried.
    expect(
      carryMicros({
        grantedMicros: granted,
        unusedMicros: 3000 * C,
        month,
        now: at("2027-01-16T00:00:00.000Z"),
      }),
    ).toBe(2000 * C);
  });

  it("carries nothing for a light user or a month that ran its course", () => {
    expect(
      carryMicros({
        grantedMicros: granted,
        unusedMicros: 9000 * C,
        month,
        now: at("2027-01-16T00:00:00.000Z"),
      }),
    ).toBe(0);
    expect(
      carryMicros({
        grantedMicros: granted,
        unusedMicros: 0,
        month,
        now: month.end,
      }),
    ).toBe(0);
  });

  it("comes off the next grant, never below zero", () => {
    expect(firstGrantMicros(granted, 2000 * C)).toBe(8000 * C);
    expect(firstGrantMicros(granted, 0)).toBe(granted);
    expect(firstGrantMicros(2000 * C, granted)).toBe(0);
    expect(firstGrantMicros(granted, -5)).toBe(granted);
    // Whole credits.
    expect(firstGrantMicros(granted, 2000.4 * C)).toBe(8000 * C);
    expect(firstGrantMicros(granted, 2000.6 * C)).toBe(7999 * C);
  });
});

describe("isPeriodRefunded", () => {
  const snapshot = (
    lastTransaction: SubscriptionSnapshot["lastTransaction"],
  ): SubscriptionSnapshot => ({
    id: "sub_1",
    status: "active",
    productId: "prod_1",
    externalId: "pro-monthly",
    customerId: "cust_1",
    userId: null,
    currentPeriodStart: at("2026-12-16T00:01:23.305Z"),
    currentPeriodEnd: at("2027-01-16T00:01:23.305Z"),
    canceledAt: null,
    lastTransaction,
  });

  it("is true when the period in force was refunded", () => {
    expect(
      isPeriodRefunded(
        snapshot({
          id: "tran_1",
          status: "refunded",
          periodStart: at("2026-12-16T00:01:23.305Z"),
        }),
      ),
    ).toBe(true);
  });

  it("is false for a refund of an earlier period (a restarted one)", () => {
    expect(
      isPeriodRefunded(
        snapshot({
          id: "tran_1",
          status: "refunded",
          periodStart: at("2026-12-15T23:57:58.689Z"),
        }),
      ),
    ).toBe(false);
  });

  it("is false for a paid period and for no payment at all", () => {
    expect(
      isPeriodRefunded(
        snapshot({
          id: "tran_1",
          status: "paid",
          periodStart: at("2026-12-16T00:01:23.305Z"),
        }),
      ),
    ).toBe(false);
    expect(isPeriodRefunded(snapshot(null))).toBe(false);
    expect(
      isPeriodRefunded(
        snapshot({ id: "tran_1", status: "refunded", periodStart: null }),
      ),
    ).toBe(false);
  });
});

describe("pendingChangeDue", () => {
  const periodEnd = at("2027-01-15T12:00:00.000Z");
  const window = { periodEnd, leadMs: 60 * 60 * 1000, safetyMs: 5 * 60 * 1000 };
  const minutesBefore = (minutes: number) =>
    new Date(periodEnd.getTime() - minutes * 60 * 1000);

  it("opens an hour before the period ends", () => {
    expect(pendingChangeDue({ ...window, now: minutesBefore(61) })).toBe(false);
    expect(pendingChangeDue({ ...window, now: minutesBefore(60) })).toBe(true);
    expect(pendingChangeDue({ ...window, now: minutesBefore(30) })).toBe(true);
  });

  it("closes before the renewal, and stays closed after it", () => {
    expect(pendingChangeDue({ ...window, now: minutesBefore(6) })).toBe(true);
    expect(pendingChangeDue({ ...window, now: minutesBefore(5) })).toBe(false);
    expect(pendingChangeDue({ ...window, now: periodEnd })).toBe(false);
    expect(pendingChangeDue({ ...window, now: minutesBefore(-10) })).toBe(
      false,
    );
  });
});

describe("expiryMicros", () => {
  const C = 1_000_000;
  it("takes back what is left, but never more than the user holds", () => {
    expect(expiryMicros(1500 * C, 2500 * C)).toBe(1500 * C);
    // A refund in the month took 1,000: only 600 are really there.
    expect(expiryMicros(600 * C, 0)).toBe(0);
    expect(expiryMicros(600 * C, 200 * C)).toBe(200 * C);
    expect(expiryMicros(600 * C, -400 * C)).toBe(0);
    expect(expiryMicros(0, 900 * C)).toBe(0);
  });
});

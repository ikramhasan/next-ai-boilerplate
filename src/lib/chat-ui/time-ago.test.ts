import { describe, expect, it } from "vitest";
import { timeAgo } from "./time-ago";

const NOW = Date.UTC(2026, 11, 24, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("timeAgo", () => {
  it.each([
    [0, "now", 0],
    [MINUTE - 1, "now", 0],
    [MINUTE, "minutes", 1],
    [HOUR - 1, "minutes", 59],
    [HOUR, "hours", 1],
    [DAY - 1, "hours", 23],
    [DAY, "days", 1],
    [7 * DAY, "weeks", 1],
    [30 * DAY, "months", 1],
    [364 * DAY, "months", 12],
    [800 * DAY, "years", 2],
  ])("%i ms ago", (elapsed, unit, count) => {
    expect(timeAgo(NOW - elapsed, NOW)).toEqual({ unit, count });
  });

  it("is now for a time ahead of the clock", () => {
    expect(timeAgo(NOW + HOUR, NOW).unit).toBe("now");
  });
});

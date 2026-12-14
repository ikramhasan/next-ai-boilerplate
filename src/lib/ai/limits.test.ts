import { describe, expect, it } from "vitest";
import {
  DAILY_SPEND_CAP_NANO_USD,
  GLOBAL_DAILY_SPEND_CAP_NANO_USD,
  isOverConcurrencyCap,
  isOverGlobalSpendCap,
  isOverSpendCap,
  MAX_CONCURRENT_RUNS_PER_USER,
  utcDayStart,
} from "./limits";

describe("limits", () => {
  it("blocks at the daily spend cap, not before", () => {
    expect(isOverSpendCap(DAILY_SPEND_CAP_NANO_USD - 1)).toBe(false);
    expect(isOverSpendCap(DAILY_SPEND_CAP_NANO_USD)).toBe(true);
  });

  it("trips the global breaker at its cap, not before", () => {
    expect(isOverGlobalSpendCap(GLOBAL_DAILY_SPEND_CAP_NANO_USD - 1)).toBe(
      false,
    );
    expect(isOverGlobalSpendCap(GLOBAL_DAILY_SPEND_CAP_NANO_USD)).toBe(true);
  });

  it("keeps the global breaker above any one user's cap", () => {
    expect(GLOBAL_DAILY_SPEND_CAP_NANO_USD).toBeGreaterThan(
      DAILY_SPEND_CAP_NANO_USD,
    );
  });

  it("blocks a run beyond the concurrency cap", () => {
    expect(isOverConcurrencyCap(MAX_CONCURRENT_RUNS_PER_USER - 1)).toBe(false);
    expect(isOverConcurrencyCap(MAX_CONCURRENT_RUNS_PER_USER)).toBe(true);
  });

  it("counts spend per UTC day", () => {
    expect(
      utcDayStart(new Date("2026-12-14T23:59:59+05:00")).toISOString(),
    ).toBe("2026-12-14T00:00:00.000Z");
    expect(
      utcDayStart(new Date("2026-12-14T00:30:00-03:00")).toISOString(),
    ).toBe("2026-12-14T00:00:00.000Z");
  });
});

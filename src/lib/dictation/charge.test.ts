import { describe, expect, it } from "vitest";
import {
  DICTATION_MAX_SESSION_SECONDS,
  DICTATION_MODEL_ID,
  DICTATION_PRICE_NANO_USD_PER_HOUR,
} from "@/lib/ai/limits";
import { chargeMicros } from "@/lib/credits/math";
import {
  dictationBilledSeconds,
  dictationCostNanoUsd,
  dictationElapsedMs,
  dictationReserve,
  dictationSettlement,
} from "./charge";

const at = (ms: number) => new Date(Date.UTC(2026, 11, 15) + ms);

describe("dictation charge", () => {
  it("prices stream time at the list price, rounded up to a nano-dollar", () => {
    expect(DICTATION_PRICE_NANO_USD_PER_HOUR).toBe(120_000_000);
    expect(dictationCostNanoUsd(0)).toBe(0);
    expect(dictationCostNanoUsd(3600)).toBe(120_000_000);
    // 120,000,000 / 3600 = 33,333.33…
    expect(dictationCostNanoUsd(1)).toBe(33_334);
    expect(dictationCostNanoUsd(DICTATION_MAX_SESSION_SECONDS)).toBe(
      20_000_000,
    );
    expect(() => dictationCostNanoUsd(-1)).toThrow(RangeError);
    expect(() => dictationCostNanoUsd(1.5)).toThrow(RangeError);
  });

  it("bills whole seconds, rounded up, never more than the cap", () => {
    expect(dictationBilledSeconds(0)).toBe(0);
    expect(dictationBilledSeconds(1)).toBe(1);
    expect(dictationBilledSeconds(1000)).toBe(1);
    expect(dictationBilledSeconds(1001)).toBe(2);
    expect(dictationBilledSeconds(-5000)).toBe(0);
    expect(dictationBilledSeconds(10_000_000)).toBe(
      DICTATION_MAX_SESSION_SECONDS,
    );
  });

  it("measures elapsed time between 0 and the cap", () => {
    expect(dictationElapsedMs(at(0), at(12_345))).toBe(12_345);
    // A clock that went backwards charges nothing, not a negative amount.
    expect(dictationElapsedMs(at(5000), at(0))).toBe(0);
    expect(dictationElapsedMs(at(0), at(3_600_000))).toBe(
      DICTATION_MAX_SESSION_SECONDS * 1000,
    );
  });

  it("reserves the full cap at the frozen markup", () => {
    const reserve = dictationReserve(7500);
    expect(reserve.costNanoUsd).toBe(20_000_000);
    expect(reserve.creditMicros).toBe(chargeMicros(20_000_000, 7500));
    expect(reserve.creditMicros).toBe(3_500_000);
    expect(reserve.price).toEqual({
      kind: "dictation",
      modelId: DICTATION_MODEL_ID,
      nanoUsdPerHour: 120_000_000,
      billedSeconds: DICTATION_MAX_SESSION_SECONDS,
      basis: "reserve",
    });
  });

  it("settles to the measured time, never above the reserve", () => {
    const settled = dictationSettlement(at(0), at(30_200), 7500);
    expect(settled.latencyMs).toBe(30_200);
    expect(settled.price.billedSeconds).toBe(31);
    expect(settled.price.basis).toBe("measured");
    expect(settled.costNanoUsd).toBe(dictationCostNanoUsd(31));
    expect(settled.creditMicros).toBe(
      chargeMicros(dictationCostNanoUsd(31), 7500),
    );

    const long = dictationSettlement(at(0), at(86_400_000), 7500);
    expect(long.costNanoUsd).toBe(dictationReserve(7500).costNanoUsd);
    expect(long.creditMicros).toBe(dictationReserve(7500).creditMicros);
  });

  it("charges nothing at a zero markup only for zero time", () => {
    expect(dictationSettlement(at(0), at(0), 0).creditMicros).toBe(0);
    expect(dictationSettlement(at(0), at(1), 0).creditMicros).toBe(
      chargeMicros(33_334, 0),
    );
  });
});

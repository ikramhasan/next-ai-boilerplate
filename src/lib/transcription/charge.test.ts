import { describe, expect, it } from "vitest";
import { transcriptionCharge, transcriptionSeconds } from "./charge";

describe("transcription charge", () => {
  it("bills whole seconds, at least one, at most the provider's longest", () => {
    expect(transcriptionSeconds(1)).toBe(1);
    expect(transcriptionSeconds(1000)).toBe(1);
    expect(transcriptionSeconds(1001)).toBe(2);
    expect(transcriptionSeconds(10 ** 12)).toBe(18_000);
    expect(transcriptionSeconds(null)).toBe(18_000);
  });

  it("is ten cents an hour with the markup", () => {
    const hour = transcriptionCharge(3600, 7500, "reported");
    expect(hour.costNanoUsd).toBe(100_000_000);
    // $0.10 × 1.75 = 17.5 credits.
    expect(hour.creditMicros).toBe(17_500_000);
    expect(hour.price).toMatchObject({
      billedSeconds: 3600,
      basis: "reported",
    });
  });
});

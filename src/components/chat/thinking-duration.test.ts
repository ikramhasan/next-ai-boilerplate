import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import {
  formatThinkingDuration,
  markTimes,
  sumMeasured,
} from "./thinking-duration";

const t = createTranslator({
  locale: "en",
  messages: MESSAGES.en,
  namespace: "chat.thinking",
});
const format = (ms: number) => formatThinkingDuration(ms, t, "en");

describe("formatThinkingDuration", () => {
  it("says less than a second for near-instant reasoning", () => {
    expect(format(0)).toBe("less than a second");
    expect(format(38)).toBe("less than a second");
    expect(format(999)).toBe("less than a second");
  });

  it("rounds to whole seconds under a minute", () => {
    expect(format(1000)).toBe("1s");
    expect(format(6400)).toBe("6s");
    expect(format(59_400)).toBe("59s");
  });

  it("shows minutes and padded seconds from a minute", () => {
    expect(format(59_600)).toBe("1m 00s");
    expect(format(125_000)).toBe("2m 05s");
  });

  it("never prints a broken value", () => {
    expect(format(Number.NaN)).toBe("less than a second");
  });

  it("writes Bengali digits for Bengali", () => {
    const bn = createTranslator({
      locale: "bn",
      messages: MESSAGES.bn,
      namespace: "chat.thinking",
    });
    expect(formatThinkingDuration(125_000, bn, "bn")).toBe("২ মিনিট ০৫ সেকেন্ড");
  });
});

describe("markTimes", () => {
  const item = (streaming: boolean) => ({ key: "r1", streaming });

  it("times reasoning watched from start to end", () => {
    const times = new Map<string, { start: number; end?: number }>();
    markTimes(times, [item(true)], true, 0);
    const started = times.get("r1")?.start ?? 0;
    markTimes(times, [item(false)], true, 0);
    expect(times.get("r1")?.end).toBeGreaterThanOrEqual(started);
    expect(sumMeasured(times, [item(false)])).toBeGreaterThanOrEqual(0);
  });

  it("drops the clock of reasoning that ended while the screen was away", () => {
    const times = new Map([["r1", { start: 1000 }]]);
    // Shown again (at 5000) after the clock started: the end is unknown.
    markTimes(times, [item(false)], true, 5000);
    expect(times.has("r1")).toBe(false);
    expect(sumMeasured(times, [item(false)])).toBeUndefined();
  });

  it("starts no clock on reasoning it did not see begin", () => {
    const times = new Map<string, { start: number; end?: number }>();
    markTimes(times, [item(true)], false, 0);
    expect(times.size).toBe(0);
  });
});

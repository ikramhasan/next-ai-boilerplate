import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { formatThinkingDuration } from "./thinking-duration";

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

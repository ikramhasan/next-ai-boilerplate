import { describe, expect, it } from "vitest";
import {
  type CreditUsageSource,
  topSources,
  USAGE_TOP_CHATS,
} from "./usage-types";

function chats(count: number, from = 1000): CreditUsageSource[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "chat" as const,
    chatId: `chat-${index}`,
    title: `Chat ${index}`,
    creditMicros: from - index,
  }));
}

describe("topSources", () => {
  it("keeps every chat when there are few", () => {
    const sources = chats(3);
    expect(topSources(sources)).toEqual(sources);
  });

  it("sums the chats after the first ten into one row", () => {
    const sources = chats(USAGE_TOP_CHATS + 3);
    const result = topSources(sources);
    expect(result).toHaveLength(USAGE_TOP_CHATS + 1);
    expect(result.at(-1)).toEqual({
      kind: "more",
      count: 3,
      creditMicros: 1000 - 10 + (1000 - 11) + (1000 - 12),
    });
  });

  it("ranks dictation and deleted chats by what they used, never in the rest", () => {
    const sources: CreditUsageSource[] = [
      { kind: "dictation", creditMicros: 5000 },
      ...chats(USAGE_TOP_CHATS + 1),
      { kind: "deleted", creditMicros: 1 },
    ];
    const result = topSources(sources);
    expect(result[0]).toEqual({ kind: "dictation", creditMicros: 5000 });
    expect(result.at(-2)).toEqual({ kind: "deleted", creditMicros: 1 });
    expect(result.at(-1)).toMatchObject({ kind: "more", count: 1 });
  });

  it("returns nothing for no usage", () => {
    expect(topSources([])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { ChatBody } from "@/lib/sync/protocol";
import { seedOf, wholeOfSeed } from "./chat-seed";
import {
  OPEN_WINDOW_MESSAGES,
  openWindow,
  windowIndex,
} from "./message-window";

function body(turns: number, text = "x"): ChatBody {
  const messages: ChatUIMessage[] = [];
  for (let turn = 0; turn < turns; turn++) {
    messages.push(
      { id: `q${turn}`, role: "user", parts: [{ type: "text", text }] },
      { id: `a${turn}`, role: "assistant", parts: [{ type: "text", text }] },
    );
  }
  return {
    chat: {
      id: "c",
      title: null,
      modelId: "claude-opus-5-6",
      effort: "medium",
      pinned: false,
      archived: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      lastMessageAt: "2026-01-01T00:00:00.000Z",
      running: false,
      unread: false,
      sharing: null,
      version: 4,
      contentVersion: 3,
    },
    messages,
    activeRunId: null,
    branches: {
      a1: { index: 0, count: 2, siblingIds: ["a1", "b1"] },
      [`a${turns - 1}`]: { index: 1, count: 2, siblingIds: ["x", "y"] },
    },
    feedback: {
      a1: { rating: "up", comment: null },
      [`a${turns - 1}`]: { rating: "down", comment: "no" },
    },
    branchedFrom: { chatId: "from", messageId: "at", title: "Before" },
  };
}

const long = "y".repeat(2000);

describe("seedOf", () => {
  it("cuts a long chat to the window the list opens with", () => {
    const whole = body(300, long);
    const seed = seedOf(whole, null);
    const start = windowIndex(whole.messages, openWindow(whole.messages, null));
    expect(seed.before).toBe(start);
    expect(seed.tail).toEqual(whole.messages.slice(start));
    expect(seed.tail.length).toBeLessThanOrEqual(OPEN_WINDOW_MESSAGES + 1);
    expect(seed.tail[0]?.role).toBe("user");
    // The list over the tail opens with all of it.
    expect(windowIndex(seed.tail, openWindow(seed.tail, null))).toBe(0);
  });

  it("keeps only the tail's branches and ratings", () => {
    const seed = seedOf(body(300, long), null);
    expect(Object.keys(seed.branches)).toEqual(["a299"]);
    expect(Object.keys(seed.feedback)).toEqual(["a299"]);
    expect(seed.chat.contentVersion).toBe(3);
  });

  it("reaches back to the turn of a message to show", () => {
    const whole = body(300, long);
    const seed = seedOf(whole, "a40");
    expect(seed.tail[0]?.id).toBe("q40");
    expect(seed.before).toBe(80);
    expect(Object.keys(seed.branches)).toEqual(["a299"]);
    // An unknown id changes nothing.
    expect(seedOf(whole, "nope").before).toBe(seedOf(whole, null).before);
  });

  it("sends a chat whole when what comes before is light", () => {
    const whole = body(300, "x");
    const seed = seedOf(whole, null);
    expect(seed.before).toBe(0);
    expect(seed.tail).toBe(whole.messages);
    expect(seed.branches).toBe(whole.branches);
    expect(seedOf(body(3, long), null).before).toBe(0);
    // The limit is what decides.
    expect(seedOf(whole, null, 10).before).toBeGreaterThan(0);
  });
});

describe("wholeOfSeed", () => {
  it("is a body only when the seed holds everything", () => {
    const light = body(4);
    expect(wholeOfSeed(seedOf(light, null))).toEqual(light);
    expect(wholeOfSeed(seedOf(body(300, long), null))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  earlierOf,
  earlierWindow,
  heldWindow,
  OPEN_WINDOW_MESSAGES,
  openWindow,
  turnStartAt,
  windowAt,
  windowIndex,
} from "./message-window";

/** A thread of `turns` questions and answers: q0, a0, q1, a1, … */
function thread(turns: number) {
  return Array.from({ length: turns * 2 }, (_, index) => ({
    id: `${index % 2 === 0 ? "q" : "a"}${Math.floor(index / 2)}`,
    role: index % 2 === 0 ? "user" : "assistant",
  }));
}

describe("turnStartAt", () => {
  it("moves back to the question of the turn", () => {
    const messages = thread(3);
    expect(turnStartAt(messages, 3)).toBe(2);
    expect(turnStartAt(messages, 2)).toBe(2);
    expect(turnStartAt(messages, 0)).toBe(0);
  });

  it("clamps outside the list", () => {
    const messages = thread(3);
    expect(turnStartAt(messages, -4)).toBe(0);
    expect(turnStartAt(messages, 99)).toBe(4);
    expect(turnStartAt([], 3)).toBe(0);
  });

  it("starts at 0 when no question comes before", () => {
    const messages = [
      { id: "a", role: "assistant" },
      { id: "b", role: "assistant" },
    ];
    expect(turnStartAt(messages, 1)).toBe(0);
  });
});

describe("openWindow", () => {
  it("mounts a short chat whole", () => {
    expect(openWindow(thread(3), null)).toEqual({ id: null, index: 0 });
    expect(openWindow(thread(OPEN_WINDOW_MESSAGES / 2), null)).toEqual({
      id: null,
      index: 0,
    });
  });

  it("opens a long chat at its last turns, from a question", () => {
    const messages = thread(500);
    const start = openWindow(messages, null);
    const index = windowIndex(messages, start);
    expect(messages[index]?.role).toBe("user");
    expect(messages.length - index).toBeGreaterThanOrEqual(
      OPEN_WINDOW_MESSAGES,
    );
    expect(messages.length - index).toBeLessThan(OPEN_WINDOW_MESSAGES + 2);
  });

  it("opens with fewer turns when the last ones are long", () => {
    const text = "x".repeat(1200);
    const messages = thread(500).map((message) =>
      message.role === "assistant"
        ? { ...message, parts: [{ type: "text", text }] }
        : message,
    );
    const start = openWindow(messages, null);
    expect(start).toEqual({ id: "q497", index: 994 });
    // Reasoning and tool parts are not text on screen: five turns again.
    const quiet = thread(500).map((message) => ({
      ...message,
      parts: [{ type: "reasoning", text }, { type: "tool-search" }],
    }));
    expect(openWindow(quiet, null)).toEqual({ id: "q495", index: 990 });
    // An earlier message to show still wins.
    expect(openWindow(messages, "a10")).toEqual({ id: "q10", index: 20 });
  });

  it("reaches back to an earlier message to show", () => {
    const messages = thread(500);
    expect(openWindow(messages, "a10")).toEqual({ id: "q10", index: 20 });
    // One already in the window changes nothing.
    expect(openWindow(messages, "a499")).toEqual(openWindow(messages, null));
    // An unknown one is ignored.
    expect(openWindow(messages, "nope")).toEqual(openWindow(messages, null));
  });

  it("is the same for the same messages (server and browser)", () => {
    const messages = thread(321);
    expect(openWindow(messages, "q7")).toEqual(
      openWindow(structuredClone(messages), "q7"),
    );
  });
});

describe("windowIndex", () => {
  it("follows its first message", () => {
    const messages = thread(10);
    const start = windowAt(messages, 8);
    expect(windowIndex(messages, start)).toBe(8);
    // Messages added at the end change nothing.
    expect(windowIndex([...messages, ...thread(1)], start)).toBe(8);
    // Found where it moved.
    expect(windowIndex(messages.slice(2), start)).toBe(6);
  });

  it("keeps its place when its first message is gone", () => {
    const messages = thread(10);
    const start = windowAt(messages, 8);
    const switched = messages.map((message, index) =>
      index >= 7 ? { ...message, id: `${message.id}'` } : message,
    );
    expect(windowIndex(switched, start)).toBe(8);
    // Shorter now: the last turn.
    expect(windowIndex(switched.slice(0, 6), start)).toBe(4);
  });

  it("starts at 0 for a window from the first message", () => {
    expect(windowIndex(thread(4), { id: null, index: 0 })).toBe(0);
    expect(windowIndex([], { id: null, index: 0 })).toBe(0);
  });
});

describe("earlierWindow", () => {
  it("adds the turn before", () => {
    const messages = thread(10);
    expect(earlierWindow(messages, 8)).toEqual({ id: "q3", index: 6 });
    expect(earlierWindow(messages, 2)).toEqual({ id: null, index: 0 });
  });
});

describe("heldWindow", () => {
  it("keeps a partial list's window by its first message", () => {
    const end = thread(5).slice(4);
    const start = heldWindow(end, openWindow(end, null), true);
    expect(start).toEqual({ id: "q2", index: 0 });
    // The rest joins above: the window stays at that message.
    expect(windowIndex(thread(5), start)).toBe(4);
  });

  it("leaves a whole list's window alone", () => {
    const messages = thread(3);
    expect(heldWindow(messages, openWindow(messages, null), false)).toEqual({
      id: null,
      index: 0,
    });
    const long = thread(500);
    const start = openWindow(long, null);
    expect(heldWindow(long, start, true)).toBe(start);
    expect(heldWindow([], { id: null, index: 0 }, true)).toEqual({
      id: null,
      index: 0,
    });
  });
});

describe("earlierOf", () => {
  it("only ever moves the window earlier", () => {
    const messages = thread(50);
    const home = windowAt(messages, 0);
    const turn = windowAt(messages, 60);
    // Home mounted everything; a turn added from an older render does not
    // take it back.
    expect(earlierOf(messages, home, turn)).toBe(home);
    expect(earlierOf(messages, turn, home)).toBe(home);
    const later = windowAt(messages, 80);
    expect(earlierOf(messages, turn, later)).toBe(turn);
  });
});

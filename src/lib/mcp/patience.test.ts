import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MCP_TIMEOUTS } from "./limits";
import { Patience } from "./patience";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const { call, callTotal } = MCP_TIMEOUTS;

describe("how long a call may take", () => {
  it("ends without news, and in the end with news too", () => {
    const quiet = new Patience(undefined);
    vi.advanceTimersByTime(call - 1);
    expect(quiet.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(quiet.signal.reason).toMatchObject({ problem: "timeout" });

    const chatty = new Patience(undefined);
    for (let spent = 0; spent < callTotal - 1000; spent += 1000) {
      vi.advanceTimersByTime(1000);
      chatty.extend();
    }
    expect(chatty.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(chatty.signal.aborted).toBe(true);
  });

  it("stands still while questions wait, whatever the server says", () => {
    const patience = new Patience(undefined);
    patience.pause();
    patience.pause();
    patience.extend();
    vi.advanceTimersByTime(callTotal);
    patience.resume();
    patience.extend();
    vi.advanceTimersByTime(callTotal);
    expect(patience.signal.aborted).toBe(false);
    patience.resume();
    vi.advanceTimersByTime(call);
    expect(patience.signal.aborted).toBe(true);
  });
});

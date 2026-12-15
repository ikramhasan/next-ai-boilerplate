import { afterEach, describe, expect, it } from "vitest";
import {
  announceConnectionChange,
  CONNECTIONS_CHANNEL,
  type ConnectionChangedMessage,
  isConnectionChangedMessage,
  listenForConnectionChanges,
} from "./broadcast";

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

describe("connection change messages", () => {
  it("accepts only well-formed messages", () => {
    expect(
      isConnectionChangedMessage({
        type: "connection-changed",
        toolkit: "gmail",
        status: "connected",
      }),
    ).toBe(true);
    for (const value of [
      null,
      "connection-changed",
      { type: "connection-changed", toolkit: "gmail", status: "deleted" },
      { type: "other", toolkit: "gmail", status: "connected" },
      { type: "connection-changed", toolkit: 1, status: "failed" },
    ]) {
      expect(isConnectionChangedMessage(value)).toBe(false);
    }
  });

  it("delivers an announcement to listeners in other contexts", async () => {
    const received = new Promise<ConnectionChangedMessage>((resolve) => {
      cleanups.push(listenForConnectionChanges(resolve));
    });
    announceConnectionChange({ toolkit: "googledocs", status: "connected" });
    await expect(received).resolves.toEqual({
      type: "connection-changed",
      toolkit: "googledocs",
      status: "connected",
    });
  });

  it("ignores foreign messages on the channel", async () => {
    const seen: ConnectionChangedMessage[] = [];
    cleanups.push(listenForConnectionChanges((message) => seen.push(message)));
    const channel = new BroadcastChannel(CONNECTIONS_CHANNEL);
    channel.postMessage({ type: "something-else" });
    channel.postMessage({
      type: "connection-changed",
      toolkit: "gmail",
      status: "failed",
    });
    channel.close();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]?.toolkit).toBe("gmail");
  });
});

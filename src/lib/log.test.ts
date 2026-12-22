import { afterEach, describe, expect, it, vi } from "vitest";
import { aboutUser, localOnly, log, setLogSink } from "./log";

afterEach(() => setLogSink(undefined));

describe("log", () => {
  it("prints everything and sends the sink all but what is local", () => {
    const print = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const sink = vi.fn();
    setLogSink(sink);
    log.error("[chat] failed", localOnly("the provider said: hello"), 7);
    expect(print).toHaveBeenCalledWith(
      "[chat] failed",
      "the provider said: hello",
      7,
    );
    expect(sink).toHaveBeenCalledWith("error", "[chat] failed", [7], undefined);
  });

  it("tells the sink whom a line is about, and does not print it", () => {
    const print = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sink = vi.fn();
    setLogSink(sink);
    log.warn("[chat] slow", aboutUser("user-1"), 3);
    expect(print).toHaveBeenCalledWith("[chat] slow", 3);
    expect(sink).toHaveBeenCalledWith("warn", "[chat] slow", [3], "user-1");
  });

  it("survives a broken sink", () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    setLogSink(() => {
      throw new Error("down");
    });
    expect(() => log.info("still fine")).not.toThrow();
  });
});

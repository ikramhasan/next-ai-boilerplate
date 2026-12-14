// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { resilientFetch } from "./transport";

afterEach(() => {
  vi.useRealTimers();
});

describe("resilientFetch", () => {
  it("retries a reconnect through network errors and 5xx, reporting attempts", async () => {
    vi.useFakeTimers();
    const responses = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.resolve(new Response("down", { status: 503 })),
      () => Promise.resolve(new Response("ok", { status: 200 })),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => (responses.shift() ?? responses[0])?.()),
    );
    const retrying = vi.fn();
    const recovered = vi.fn();
    const pending = resilientFetch({ retrying, recovered })(
      "/api/chat/x/stream",
    );
    await vi.runAllTimersAsync();
    const response = await pending;
    expect(response.status).toBe(200);
    expect(retrying.mock.calls.map((call) => call[0])).toEqual([1, 2]);
    expect(recovered).toHaveBeenCalledOnce();
  });

  it("does not retry a POST", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const retrying = vi.fn();
    await expect(
      resilientFetch({ retrying, recovered: vi.fn() })("/api/chat", {
        method: "POST",
      }),
    ).rejects.toThrow("Failed to fetch");
    expect(retrying).not.toHaveBeenCalled();
  });

  it("gives up after the window", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const pending = resilientFetch(
      { retrying: vi.fn(), recovered: vi.fn() },
      5000,
    )("/x");
    const check = expect(pending).rejects.toThrow("Failed to fetch");
    await vi.runAllTimersAsync();
    await check;
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { withRetries } from "./write-retry";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("withRetries", () => {
  it("returns the first success without waiting", async () => {
    const write = vi.fn(async () => "ok");
    const started = Date.now();
    await expect(withRetries(write, [1000])).resolves.toBe("ok");
    expect(write).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("retries a failing write and returns its later success", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const write = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("connection reset"))
      .mockResolvedValueOnce("ok");
    await expect(withRetries(write, [1, 1])).resolves.toBe("ok");
    expect(write).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("throws the last error after every attempt failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let attempt = 0;
    const write = vi.fn(async () => {
      attempt += 1;
      throw new Error(`failure ${attempt}`);
    });
    await expect(withRetries(write, [1, 1])).rejects.toThrow("failure 3");
    expect(write).toHaveBeenCalledTimes(3);
  });
});

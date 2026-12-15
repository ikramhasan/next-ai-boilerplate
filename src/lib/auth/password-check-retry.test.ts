import { APIError } from "better-auth/api";
import { describe, expect, it, vi } from "vitest";
import { retryingHash } from "./password-check-retry";

const serviceDown = () =>
  new APIError("INTERNAL_SERVER_ERROR", {
    message: "Failed to check password. Status: 502",
  });

describe("retryingHash", () => {
  it("retries when the breach service failed, then hashes", async () => {
    const hash = vi
      .fn<(password: string) => Promise<string>>()
      .mockRejectedValueOnce(serviceDown())
      .mockResolvedValueOnce("hashed");
    await expect(retryingHash(hash, [0, 0])("secret")).resolves.toBe("hashed");
    expect(hash).toHaveBeenCalledTimes(2);
  });

  it("still refuses when the service keeps failing (fails closed)", async () => {
    const hash = vi
      .fn<(password: string) => Promise<string>>()
      .mockRejectedValue(serviceDown());
    await expect(retryingHash(hash, [0, 0])("secret")).rejects.toThrow(
      "Failed to check password",
    );
    expect(hash).toHaveBeenCalledTimes(3);
  });

  it("does not retry a compromised password or any other error", async () => {
    const compromised = APIError.from("BAD_REQUEST", {
      message: "This password appears in a known data breach.",
      code: "PASSWORD_COMPROMISED",
    });
    const hash = vi
      .fn<(password: string) => Promise<string>>()
      .mockRejectedValue(compromised);
    await expect(retryingHash(hash, [0, 0])("secret")).rejects.toBe(
      compromised,
    );
    expect(hash).toHaveBeenCalledTimes(1);
  });
});

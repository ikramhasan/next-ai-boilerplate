import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const {
  alertIdOf,
  alertToken,
  deviceTokenHash,
  newDeviceToken,
  readDeviceToken,
} = await import("@/lib/auth/device-token");

const alertId = "0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11";

describe("the device cookie", () => {
  it("is read by its exact name, and only when well formed", () => {
    const token = newDeviceToken();
    expect(readDeviceToken(`a=b; app.device=${token}`, false)).toBe(token);
    expect(readDeviceToken(`__Host-app.device=${token}`, true)).toBe(token);
    // Over https a plain cookie, which a subdomain could set, is ignored.
    expect(readDeviceToken(`app.device=${token}`, true)).toBeNull();
    expect(readDeviceToken(`app.device=${token}x`, false)).toBeNull();
    expect(readDeviceToken("app.device=", false)).toBeNull();
    expect(readDeviceToken(null, false)).toBeNull();
  });

  it("is stored differently for each user of a browser", () => {
    const token = newDeviceToken();
    expect(deviceTokenHash("a", token)).not.toBe(deviceTokenHash("b", token));
    expect(deviceTokenHash("a", token)).not.toContain(token);
  });
});

describe("the email's link", () => {
  it("opens only what we signed", () => {
    const token = alertToken("secret", alertId);
    expect(alertIdOf("secret", token)).toBe(alertId);
    expect(alertIdOf("other secret", token)).toBeNull();
    const other = alertToken("secret", crypto.randomUUID());
    expect(alertIdOf("secret", `${alertId}.${other.split(".")[1]}`)).toBeNull();
    for (const bad of [alertId, `${alertId}.`, "", null, undefined, [token]]) {
      expect(alertIdOf("secret", bad)).toBeNull();
    }
  });
});

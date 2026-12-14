import { describe, expect, it } from "vitest";
import {
  isPasswordConfirmed,
  isSessionFresh,
  SUDO_WINDOW_MS,
} from "@/lib/auth/sudo";

const now = Date.parse("2026-12-14T12:00:00Z");
const ago = (ms: number) => new Date(now - ms);

describe("isSessionFresh", () => {
  it("accepts a new session or a recent password confirmation", () => {
    expect(isSessionFresh({ createdAt: ago(60_000) }, now)).toBe(true);
    expect(
      isSessionFresh(
        { createdAt: ago(86_400_000), reauthenticatedAt: ago(1000) },
        now,
      ),
    ).toBe(true);
  });

  it("rejects an old session that has not re-confirmed", () => {
    expect(isSessionFresh({ createdAt: ago(SUDO_WINDOW_MS + 1) }, now)).toBe(
      false,
    );
    expect(
      isSessionFresh(
        { createdAt: ago(86_400_000), reauthenticatedAt: ago(SUDO_WINDOW_MS) },
        now,
      ),
    ).toBe(false);
    expect(isSessionFresh({ createdAt: "garbage" }, now)).toBe(false);
  });
});

describe("isPasswordConfirmed", () => {
  it("accepts only a password confirmation in the last 10 minutes", () => {
    expect(isPasswordConfirmed({ reauthenticatedAt: ago(1000) }, now)).toBe(
      true,
    );
    expect(
      isPasswordConfirmed({ reauthenticatedAt: ago(SUDO_WINDOW_MS) }, now),
    ).toBe(false);
  });

  it("never counts a new session as a confirmation", () => {
    const brandNew = { createdAt: ago(1000), reauthenticatedAt: null };
    expect(isPasswordConfirmed(brandNew, now)).toBe(false);
    expect(isPasswordConfirmed({ reauthenticatedAt: "garbage" }, now)).toBe(
      false,
    );
    // A timestamp from the future (clock skew beyond a minute) is refused.
    expect(
      isPasswordConfirmed({ reauthenticatedAt: new Date(now + 120_000) }, now),
    ).toBe(false);
  });
});

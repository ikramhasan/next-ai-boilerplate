import { describe, expect, it } from "vitest";
import { isSessionFresh, SUDO_WINDOW_MS } from "@/lib/auth/sudo";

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

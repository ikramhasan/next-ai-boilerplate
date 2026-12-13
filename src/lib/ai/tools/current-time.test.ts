// @vitest-environment node
import { describe, expect, it } from "vitest";
import { currentTime } from "./current-time";
import { currentTimeOutput } from "./schemas";

describe("currentTime", () => {
  const now = new Date("2026-12-14T09:30:00Z");

  it("formats the instant in the requested zone", () => {
    const result = currentTime("Europe/Berlin", now);
    expect(currentTimeOutput.parse(result)).toEqual(result);
    expect(result.iso).toBe("2026-12-14T09:30:00.000Z");
    expect(result.local).toContain("10:30");
    expect(result.utcOffset).toBe("GMT+01:00");
  });

  it("rejects unknown zones", () => {
    expect(() => currentTime("Mars/Olympus", now)).toThrow(/Unknown time zone/);
  });
});

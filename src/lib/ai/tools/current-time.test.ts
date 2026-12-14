import { describe, expect, it } from "vitest";
import { currentTime, currentTimeFor } from "./current-time";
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

describe("currentTimeFor", () => {
  const now = new Date("2026-12-14T09:30:00Z");

  it("uses the user's zone when the model asks for none", () => {
    const result = currentTimeFor(undefined, "Asia/Kolkata", now);
    expect(currentTimeOutput.parse(result)).toEqual(result);
    expect(result.timeZone).toBe("Asia/Kolkata");
    expect(result.local).toContain("15:00");
    expect(result.userTimeZone).toBe(true);
  });

  it("falls back to UTC, saying so, when the user's zone is unknown", () => {
    const result = currentTimeFor(undefined, null, now);
    expect(result.timeZone).toBe("UTC");
    expect(result.local).toContain("09:30");
    expect(result.userTimeZone).toBe(false);
  });

  it("answers for a zone the model asks for", () => {
    const result = currentTimeFor("America/New_York", "Asia/Kolkata", now);
    expect(result.timeZone).toBe("America/New_York");
    expect(result.userTimeZone).toBe(false);
    // Asking for the user's own zone, in any spelling, is still theirs.
    expect(currentTimeFor("asia/kolkata", "Asia/Kolkata", now)).toMatchObject({
      userTimeZone: true,
    });
    expect(() => currentTimeFor("Mars/Olympus", null, now)).toThrow(
      /Unknown time zone/,
    );
  });
});

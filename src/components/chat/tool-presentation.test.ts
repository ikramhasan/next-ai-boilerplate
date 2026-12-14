import { describe, expect, it } from "vitest";
import { chatTools } from "@/lib/ai/tools/registry";
import { APPROVAL_TOOLS, ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import {
  isBackgroundTool,
  presentationOf,
  TOOL_PRESENTATION,
} from "./tool-presentation";

describe("tool presentation", () => {
  it("covers exactly the registered tools", () => {
    expect(Object.keys(TOOL_PRESENTATION).sort()).toEqual(
      Object.keys(chatTools).sort(),
    );
  });

  it("keeps tools the user takes part in out of the thinking block", () => {
    for (const name of [...APPROVAL_TOOLS, ASK_USER_TOOL]) {
      expect(presentationOf(name).kind).toBe("foreground");
    }
  });

  it("says what a tool did in words", () => {
    const time = TOOL_PRESENTATION.getCurrentTime;
    const input = { timeZone: "America/New_York" };
    expect(time.label({ state: "running", input, output: undefined })).toBe(
      "Checking the time in New York",
    );
    const output = {
      timeZone: "America/New_York",
      iso: "2026-12-14T15:30:00.000Z",
      local: "Monday, 14 December 2026, 10:30",
      utcOffset: "GMT-05:00",
    };
    expect(time.label({ state: "done", input, output })).toBe(
      "Checked the time in New York",
    );
    expect(time.detail?.({ state: "done", input, output })).toBe("10:30");
  });

  it("names no place for the user's own time, and UTC when it fell back", () => {
    const time = TOOL_PRESENTATION.getCurrentTime;
    const at = {
      iso: "2026-12-14T15:30:00.000Z",
      local: "Monday, 14 December 2026 at 21:00",
      utcOffset: "GMT+05:30",
    };
    expect(time.label({ state: "running", input: {}, output: undefined })).toBe(
      "Checking the time",
    );
    expect(
      time.label({
        state: "done",
        input: {},
        output: { ...at, timeZone: "Asia/Kolkata", userTimeZone: true },
      }),
    ).toBe("Checked the time");
    expect(
      time.label({
        state: "done",
        input: {},
        output: { ...at, timeZone: "UTC", userTimeZone: false },
      }),
    ).toBe("Checked the time in UTC");
    // Newer ICU data says "at" between the date and the time.
    expect(
      time.detail?.({
        state: "done",
        input: {},
        output: { ...at, timeZone: "Asia/Kolkata", userTimeZone: true },
      }),
    ).toBe("21:00");
  });

  it("treats an unknown tool as background, without its payload", () => {
    expect(isBackgroundTool({ type: "dynamic-tool", toolName: "search" })).toBe(
      true,
    );
    expect(
      presentationOf("search").label({
        state: "done",
        input: { secret: "x" },
        output: { rows: 3 },
      }),
    ).toBe("Used a tool");
  });
});

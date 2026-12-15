import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { chatTools } from "@/lib/ai/tools/registry";
import { APPROVAL_TOOLS, ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import {
  isBackgroundTool,
  presentationOf,
  TOOL_PRESENTATION,
  type ToolWords,
} from "./tool-presentation";

const words: ToolWords = {
  t: createTranslator({
    locale: "en",
    messages: MESSAGES.en,
    namespace: "chat.tools",
  }),
  locale: "en",
};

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
    expect(
      time.label({ state: "running", input, output: undefined }, words),
    ).toBe("Checking the time in New York");
    const output = {
      timeZone: "America/New_York",
      iso: "2026-12-14T15:30:00.000Z",
      local: "Monday, 14 December 2026, 10:30",
      utcOffset: "GMT-05:00",
    };
    expect(time.label({ state: "done", input, output }, words)).toBe(
      "Checked the time in New York",
    );
    expect(time.detail?.({ state: "done", input, output }, words)).toBe(
      "10:30",
    );
  });

  it("names no place for the user's own time, and UTC when it fell back", () => {
    const time = TOOL_PRESENTATION.getCurrentTime;
    const at = {
      iso: "2026-12-14T15:30:00.000Z",
      local: "Monday, 14 December 2026 at 21:00",
      utcOffset: "GMT+05:30",
    };
    expect(
      time.label({ state: "running", input: {}, output: undefined }, words),
    ).toBe("Checking the time");
    expect(
      time.label(
        {
          state: "done",
          input: {},
          output: { ...at, timeZone: "Asia/Kolkata", userTimeZone: true },
        },
        words,
      ),
    ).toBe("Checked the time");
    expect(
      time.label(
        {
          state: "done",
          input: {},
          output: { ...at, timeZone: "UTC", userTimeZone: false },
        },
        words,
      ),
    ).toBe("Checked the time in UTC");
    // Newer ICU data says "at" between the date and the time.
    expect(
      time.detail?.(
        {
          state: "done",
          input: {},
          output: { ...at, timeZone: "Asia/Kolkata", userTimeZone: true },
        },
        words,
      ),
    ).toBe("21:00");
  });

  it("says what the web tools did, never what they returned", () => {
    const search = TOOL_PRESENTATION.searchWeb;
    const input = { query: "postgres queue" };
    expect(
      search.label({ state: "running", input, output: undefined }, words),
    ).toBe("Searching for “postgres queue”");
    expect(
      search.label({ state: "running", input: {}, output: undefined }, words),
    ).toBe("Searching the web");
    const output = {
      query: "postgres queue",
      results: [
        { title: "A", url: "https://a.example.com", site: "A", snippet: "" },
      ],
    };
    expect(search.label({ state: "done", input, output }, words)).toBe(
      "Searched for “postgres queue”",
    );
    expect(search.detail?.({ state: "done", input, output }, words)).toBe(
      "1 result",
    );
    expect(
      search.label({ state: "error", input, output: undefined }, words),
    ).toBe("Couldn't search for “postgres queue”");

    const read = TOOL_PRESENTATION.readWebPage;
    const url = "https://www.example.com/guide";
    expect(
      read.label(
        { state: "running", input: { url }, output: undefined },
        words,
      ),
    ).toBe("Reading example.com");
    expect(
      read.label(
        {
          state: "done",
          input: { url },
          output: {
            url: "https://docs.example.org/guide",
            title: "Guide",
            site: "docs.example.org",
            text: "…",
            truncated: false,
          },
        },
        words,
      ),
    ).toBe("Read docs.example.org");
    expect(
      read.label({ state: "error", input: { url }, output: undefined }, words),
    ).toBe("Couldn't read example.com");
  });

  it("treats an unknown tool as background, without its payload", () => {
    expect(isBackgroundTool({ type: "dynamic-tool", toolName: "search" })).toBe(
      true,
    );
    expect(
      presentationOf("search").label(
        {
          state: "done",
          input: { secret: "x" },
          output: { rows: 3 },
        },
        words,
      ),
    ).toBe("Used a tool");
  });

  it("words a note's outcome with and without a subject", () => {
    const outcome = TOOL_PRESENTATION.sendNoteToSelf.approval?.outcome;
    const output = {
      to: "me@example.com",
      sent: true as const,
      sentAt: "2026-12-14T15:30:00.000Z",
    };
    expect(
      outcome?.(
        {
          state: "done",
          input: { subject: "Hi", body: "x" },
          output,
          declined: false,
        },
        words,
      ),
    ).toBe("Sent “Hi” to me@example.com");
    expect(
      outcome?.(
        {
          state: "done",
          input: { body: "x" },
          output,
          declined: false,
        },
        words,
      ),
    ).toBe("Sent to me@example.com");
  });

  it("tells the time in the viewer's digits", () => {
    const bn: ToolWords = {
      t: createTranslator({
        locale: "bn",
        messages: MESSAGES.bn,
        namespace: "chat.tools",
      }),
      locale: "bn",
    };
    expect(
      TOOL_PRESENTATION.getCurrentTime.detail?.(
        {
          state: "done",
          input: {},
          output: {
            timeZone: "Asia/Dhaka",
            iso: "2026-12-14T15:30:00.000Z",
            local: "Monday, 14 December 2026, 21:30",
            utcOffset: "GMT+06:00",
          },
        },
        bn,
      ),
    ).toBe("২১:৩০");
  });
});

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
  toolkitNameOfTool,
  wentThroughApproval,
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

  describe("connection tools", () => {
    const search = TOOL_PRESENTATION.COMPOSIO_SEARCH_TOOLS;
    const schemas = TOOL_PRESENTATION.COMPOSIO_GET_TOOL_SCHEMAS;
    const manage = TOOL_PRESENTATION.COMPOSIO_MANAGE_CONNECTIONS;
    const execute = TOOL_PRESENTATION.COMPOSIO_MULTI_EXECUTE_TOOL;
    const tools = (...slugs: string[]) => ({
      tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })),
    });

    it("names apps from tool slugs", () => {
      expect(toolkitNameOfTool("GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN")).toBe(
        "Google Docs",
      );
      expect(toolkitNameOfTool("MICROSOFT_TEAMS_SEND_MESSAGE")).toBe(
        "Microsoft Teams",
      );
      expect(toolkitNameOfTool("ACMECRM_LIST_DEALS")).toBe("Acmecrm");
    });

    it("folds search, schemas and execution into the thinking block", () => {
      for (const name of [
        "COMPOSIO_SEARCH_TOOLS",
        "COMPOSIO_GET_TOOL_SCHEMAS",
        "COMPOSIO_MULTI_EXECUTE_TOOL",
      ]) {
        expect(
          isBackgroundTool({ type: `tool-${name}`, state: "output-available" }),
        ).toBe(true);
      }
      expect(presentationOf("COMPOSIO_MANAGE_CONNECTIONS").kind).toBe(
        "foreground",
      );
    });

    it("shows an execution that went through approval as its card", () => {
      const type = "tool-COMPOSIO_MULTI_EXECUTE_TOOL";
      expect(
        isBackgroundTool({
          type,
          state: "approval-requested",
          approval: { id: "a" },
        }),
      ).toBe(false);
      expect(
        isBackgroundTool({
          type,
          state: "output-available",
          approval: { id: "a", approved: true },
        }),
      ).toBe(false);
      expect(isBackgroundTool({ type, state: "output-denied" })).toBe(false);
      expect(isBackgroundTool({ type, state: "input-streaming" })).toBe(true);
    });

    it("says what a search does and found", () => {
      expect(
        search.label(
          {
            state: "running",
            input: { queries: [{ use_case: "create a google doc" }] },
            output: undefined,
          },
          words,
        ),
      ).toBe("Looking for tools to create a google doc");
      expect(
        search.label(
          {
            state: "done",
            input: undefined,
            output: {
              toolkit_connection_statuses: [
                { toolkit: "googledocs", has_active_connection: false },
                { toolkit: "gmail", has_active_connection: true },
              ],
            },
          },
          words,
        ),
      ).toBe("Found tools for Google Docs and Gmail");
      expect(
        search.label(
          { state: "error", input: undefined, output: undefined },
          words,
        ),
      ).toBe("Couldn't look for tools");
    });

    it("says which tools it reads", () => {
      expect(
        schemas.label(
          {
            state: "running",
            input: { tool_slugs: ["GMAIL_SEND_EMAIL", "SLACK_SEND_MESSAGE"] },
            output: undefined,
          },
          words,
        ),
      ).toBe("Reading how to use 2 tools");
      expect(
        schemas.label(
          {
            state: "done",
            input: { tool_slugs: ["GMAIL_SEND_EMAIL"] },
            output: {},
          },
          words,
        ),
      ).toBe("Read how to use “Send email”");
    });

    it("says what an execution does, never its payload", () => {
      const one = tools("GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN");
      expect(
        execute.label(
          { state: "running", input: one, output: undefined },
          words,
        ),
      ).toBe("Running “Create document markdown” in Google Docs");
      const three = tools(
        "GMAIL_SEND_EMAIL",
        "SLACK_SEND_MESSAGE",
        "GMAIL_FETCH_EMAILS",
      );
      const output = {
        results: [
          { tool_slug: "GMAIL_SEND_EMAIL", error: null },
          { tool_slug: "SLACK_SEND_MESSAGE", error: "channel_not_found" },
          { tool_slug: "GMAIL_FETCH_EMAILS", error: null },
        ],
      };
      expect(
        execute.label({ state: "done", input: three, output }, words),
      ).toBe("Ran 3 actions in Gmail and Slack");
      expect(
        execute.detail?.({ state: "done", input: three, output }, words),
      ).toBe("1 failed");
      expect(
        execute.label(
          {
            state: "done",
            input: one,
            output: { outcome: "unknown", message: "…" },
          },
          words,
        ),
      ).toBe(
        "Couldn't confirm whether “Create document markdown” ran in Google Docs",
      );
      expect(
        execute.label(
          { state: "error", input: three, output: undefined },
          words,
        ),
      ).toBe("Couldn't run 3 actions in Gmail and Slack");
    });

    it("asks to approve an execution in words", () => {
      const approval = execute.approval;
      const single = {
        state: "running" as const,
        input: tools("GMAIL_SEND_EMAIL"),
        output: undefined,
      };
      expect(approval?.title(single, words)).toBe("Send email with Gmail?");
      expect(approval?.details?.(single, words)).toEqual([
        {
          key: "0:GMAIL_SEND_EMAIL",
          title: "Send email",
          subtitle: "Gmail",
          fields: [],
          more: 0,
        },
      ]);
      const several = {
        state: "running" as const,
        input: tools(
          "GMAIL_SEND_EMAIL",
          "SLACK_SEND_MESSAGE",
          "GMAIL_FETCH_EMAILS",
        ),
        output: undefined,
      };
      expect(approval?.title(several, words)).toBe(
        "Run 3 actions in Gmail and Slack?",
      );
      expect(
        approval
          ?.details?.(several, words)
          .map((detail) => `${detail.title} (${detail.subtitle})`),
      ).toEqual([
        "Send email (Gmail)",
        "Send message (Slack)",
        "Fetch emails (Gmail)",
      ]);
      expect(approval?.outcome({ ...several, declined: true }, words)).toBe(
        "Declined",
      );
      expect(
        approval?.outcome(
          {
            ...several,
            state: "done",
            output: { results: [] },
            declined: false,
          },
          words,
        ),
      ).toBe("Done");
      expect(
        approval?.outcome(
          { ...several, state: "error", declined: false },
          words,
        ),
      ).toBe("Approved, then it failed");
    });

    it("shows each action's main arguments in words, never JSON", () => {
      const step = {
        state: "running" as const,
        input: {
          tools: [
            {
              tool_slug: "GMAIL_SEND_EMAIL",
              arguments: {
                recipient_email: "ada@example.com",
                subject: "Launch",
                body: "x".repeat(400),
                attachments: [{ name: "a.pdf" }, { name: "b.pdf" }],
                api_key: "sk-123",
                is_html: false,
              },
            },
          ],
        },
        output: undefined,
      };
      const [detail] = execute.approval?.details?.(step, words) ?? [];
      expect(detail?.fields.map((field) => [field.label, field.value])).toEqual(
        [
          ["Recipient email", "ada@example.com"],
          ["Subject", "Launch"],
          ["Body", `${"x".repeat(139)}…`],
          ["Attachments", "2 items"],
          ["API key", "••••••"],
        ],
      );
      expect(detail?.more).toBe(1);
    });

    it("shows an approval tool that ran without asking as its own card", () => {
      const ranInBypass = {
        type: "tool-sendNoteToSelf",
        state: "output-available",
      };
      expect(isBackgroundTool(ranInBypass)).toBe(false);
      expect(wentThroughApproval(ranInBypass)).toBe(false);
      expect(
        wentThroughApproval({
          ...ranInBypass,
          approval: { id: "a", approved: true },
        }),
      ).toBe(true);
      expect(
        TOOL_PRESENTATION.requestApproval.label(
          {
            state: "done",
            input: { action: "Rewrite all 12 sections" },
            output: { approved: true },
          },
          words,
        ),
      ).toBe("Went ahead without asking: Rewrite all 12 sections");
    });

    it("tells the user which apps need connecting", () => {
      const output = {
        connections: [
          {
            toolkit: "googledocs",
            name: "Google Docs",
            logoUrl: null,
            status: "needs-connection" as const,
          },
          {
            toolkit: "hackernews",
            name: "Hacker News",
            logoUrl: null,
            status: "connected" as const,
          },
        ],
        instructions: "…",
      };
      expect(
        manage.label(
          {
            state: "running",
            input: { toolkits: ["googledocs"] },
            output: undefined,
          },
          words,
        ),
      ).toBe("Checking the connection to Google Docs");
      expect(
        manage.label({ state: "done", input: undefined, output }, words),
      ).toBe("Google Docs needs connecting");
      const connected = {
        ...output,
        connections: [
          { ...output.connections[1], status: "connected" as const },
        ],
      } as typeof output;
      expect(
        manage.label(
          { state: "done", input: undefined, output: connected },
          words,
        ),
      ).toBe("Connected to Hacker News");
    });

    it("says it in Bengali, with app and tool names as data", () => {
      const bn: ToolWords = {
        t: createTranslator({
          locale: "bn",
          messages: MESSAGES.bn,
          namespace: "chat.tools",
        }),
        locale: "bn",
      };
      const three = {
        state: "running" as const,
        input: tools(
          "GMAIL_SEND_EMAIL",
          "SLACK_SEND_MESSAGE",
          "GOOGLEDOCS_CREATE_DOCUMENT",
        ),
        output: undefined,
      };
      // Bengali digits, and a Bengali list of the apps.
      expect(execute.approval?.title(three, bn)).toBe(
        "Gmail, Slack এবং Google Docs-এ ৩টি কাজ চালাবেন?",
      );
      expect(
        execute.label(
          {
            state: "done",
            input: tools("GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN"),
            output: {},
          },
          bn,
        ),
      ).toBe("Google Docs-এ “Create document markdown” চালিয়েছে");
      const [detail] =
        execute.approval?.details?.(
          {
            state: "running",
            input: {
              tools: [
                {
                  tool_slug: "GMAIL_SEND_EMAIL",
                  arguments: { count: 12345, is_html: false, to: [] },
                },
              ],
            },
            output: undefined,
          },
          bn,
        ) ?? [];
      expect(detail?.fields.map((field) => [field.label, field.value])).toEqual(
        [
          ["Count", "১২,৩৪৫"],
          ["Is HTML", "না"],
          ["To", "কিছু নেই"],
        ],
      );
      expect(
        TOOL_PRESENTATION.requestApproval.label(
          { state: "done", input: {}, output: { approved: true } },
          bn,
        ),
      ).toBe("জিজ্ঞেস না করেই এগিয়েছে");
    });
  });
});

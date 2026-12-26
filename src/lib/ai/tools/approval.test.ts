import type { ModelMessage } from "ai";
import { describe, expect, it, vi } from "vitest";
import { compactionMessage } from "@/lib/ai/chat/compaction";
import {
  approvalNeeded,
  chatToolApproval,
  hasApprovalRequest,
  hasOutsideContent,
  hasUnknownUrl,
  multiExecuteSlugs,
  type ToolWriteClass,
} from "./approval";

const read = (slug: string): ToolWriteClass => ({ slug, readOnly: true });
const write = (slug: string): ToolWriteClass => ({ slug, readOnly: false });

describe("approvalNeeded", () => {
  it("asks for the approval tools in ask mode, never in bypass", () => {
    for (const name of [
      "sendNoteToSelf",
      "requestApproval",
      "COMPOSIO_REMOTE_WORKBENCH",
      "COMPOSIO_REMOTE_BASH_TOOL",
    ]) {
      expect(approvalNeeded("ask", name, null)).toBe(true);
      expect(approvalNeeded("bypass", name, null)).toBe(false);
    }
  });

  it("asks for a multi-execute batch with any write, or when unknown", () => {
    const name = "COMPOSIO_MULTI_EXECUTE_TOOL";
    expect(approvalNeeded("ask", name, [read("A"), read("B")])).toBe(false);
    expect(approvalNeeded("ask", name, [read("A"), write("B")])).toBe(true);
    expect(approvalNeeded("ask", name, [])).toBe(true);
    expect(approvalNeeded("ask", name, null)).toBe(true);
    expect(approvalNeeded("bypass", name, [write("B")])).toBe(false);
  });

  it("asks for the memory tools only with outside content, never in bypass", () => {
    for (const name of ["saveMemory", "deleteMemory"]) {
      expect(approvalNeeded("ask", name, null)).toBe(false);
      expect(approvalNeeded("ask", name, null, false)).toBe(false);
      expect(approvalNeeded("ask", name, null, true)).toBe(true);
      expect(approvalNeeded("bypass", name, null, true)).toBe(false);
    }
    // Outside content changes nothing for the other tools.
    expect(approvalNeeded("ask", "getCurrentTime", null, true)).toBe(false);
  });

  it("never asks for the other tools", () => {
    for (const name of [
      "getCurrentTime",
      "askUser",
      "COMPOSIO_SEARCH_TOOLS",
      "COMPOSIO_GET_TOOL_SCHEMAS",
      "COMPOSIO_MANAGE_CONNECTIONS",
    ]) {
      expect(approvalNeeded("ask", name, null)).toBe(false);
    }
  });
});

/** A turn that searched the web: its result is outside content. */
const searched: ModelMessage[] = [
  { role: "user", content: [{ type: "text", text: "Look it up" }] },
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "call_0",
        toolName: "searchWeb",
        input: { query: "x" },
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "call_0",
        toolName: "searchWeb",
        output: { type: "json", value: { query: "x", results: [] } },
      },
    ],
  },
];

describe("hasOutsideContent", () => {
  const result = (toolName: string): ModelMessage => ({
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "call_0",
        toolName,
        output: { type: "json", value: {} },
      },
    ],
  });

  it("is false for what the user typed and the app's own tools", () => {
    expect(hasOutsideContent([])).toBe(false);
    expect(
      hasOutsideContent([
        { role: "system", content: "You are Claude." },
        { role: "user", content: "Hi" },
        { role: "user", content: [{ type: "text", text: "Hi" }] },
        { role: "assistant", content: "Hello" },
        result("getCurrentTime"),
        result("saveMemory"),
        result("askUser"),
        result("sendNoteToSelf"),
      ]),
    ).toBe(false);
  });

  it("is true for a web or connection tool's result", () => {
    expect(hasOutsideContent(searched)).toBe(true);
    for (const name of [
      "searchWeb",
      "readWebPage",
      "COMPOSIO_SEARCH_TOOLS",
      "COMPOSIO_GET_TOOL_SCHEMAS",
      "COMPOSIO_MANAGE_CONNECTIONS",
      "COMPOSIO_MULTI_EXECUTE_TOOL",
    ]) {
      expect(hasOutsideContent([result(name)])).toBe(true);
    }
  });

  it("is true for a summary, which may retell such content", () => {
    expect(
      hasOutsideContent([
        compactionMessage({ messageId: "a1", summary: "S", signature: "s" }),
        { role: "user", content: [{ type: "text", text: "Hi" }] },
      ]),
    ).toBe(true);
  });

  it("is true for an attachment in a user message", () => {
    expect(
      hasOutsideContent([
        {
          role: "user",
          content: [
            { type: "text", text: "Read this" },
            {
              type: "file",
              data: "app-attachment://x",
              mediaType: "application/pdf",
            },
          ],
        },
      ]),
    ).toBe(true);
    expect(
      hasOutsideContent([
        {
          role: "user",
          content: [{ type: "image", image: "app-attachment://x" }],
        },
      ]),
    ).toBe(true);
  });
});

describe("chatToolApproval", () => {
  const call = (toolName: string, input: unknown = {}) => ({
    toolCall: { toolCallId: "call_1", toolName, input },
    messages: [] as ModelMessage[],
  });
  const batch = (...slugs: string[]) => ({
    tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })),
  });

  it("classifies a multi-execute batch and asks only for writes", async () => {
    const classify = vi.fn(async (slugs: string[]) =>
      slugs.map((slug) => (slug.includes("SEND") ? write(slug) : read(slug))),
    );
    const decide = chatToolApproval("ask", classify);
    expect(
      await decide(
        call("COMPOSIO_MULTI_EXECUTE_TOOL", batch("GMAIL_FETCH_EMAILS")),
      ),
    ).toBe("not-applicable");
    expect(
      await decide(
        call(
          "COMPOSIO_MULTI_EXECUTE_TOOL",
          batch("GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"),
        ),
      ),
    ).toBe("user-approval");
    expect(classify).toHaveBeenLastCalledWith([
      "GMAIL_FETCH_EMAILS",
      "GMAIL_SEND_EMAIL",
    ]);
    expect(await decide(call("sendNoteToSelf"))).toBe("user-approval");
    expect(await decide(call("COMPOSIO_SEARCH_TOOLS"))).toBe("not-applicable");
  });

  it("asks when the classification fails", async () => {
    const decide = chatToolApproval("ask", async () => {
      throw new Error("database down");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {
      // Silenced: the failure is the point of the test.
    });
    expect(
      await decide(call("COMPOSIO_MULTI_EXECUTE_TOOL", batch("X_READ"))),
    ).toBe("user-approval");
    error.mockRestore();
  });

  it("asks for nothing in bypass mode, without classifying", async () => {
    const classify = vi.fn(async () => [write("X")]);
    const decide = chatToolApproval("bypass", classify);
    for (const name of [
      "sendNoteToSelf",
      "requestApproval",
      "COMPOSIO_MULTI_EXECUTE_TOOL",
    ]) {
      expect(await decide(call(name, batch("GMAIL_SEND_EMAIL")))).toBe(
        "not-applicable",
      );
    }
    expect(classify).not.toHaveBeenCalled();
  });

  it("keeps asking for a call that was asked about, whatever the mode", async () => {
    const messages: ModelMessage[] = [
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "call_1",
            toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
            input: batch("GMAIL_FETCH_EMAILS"),
          },
          {
            type: "tool-approval-request",
            approvalId: "approval-call_1",
            toolCallId: "call_1",
          },
        ],
      },
    ];
    const classify = vi.fn(async (slugs: string[]) => slugs.map(read));
    for (const mode of ["ask", "bypass"] as const) {
      const decide = chatToolApproval(mode, classify);
      expect(
        await decide({
          ...call("COMPOSIO_MULTI_EXECUTE_TOOL", batch("GMAIL_FETCH_EMAILS")),
          messages,
        }),
      ).toBe("user-approval");
    }
    expect(classify).not.toHaveBeenCalled();
    expect(hasApprovalRequest(messages, "call_2")).toBe(false);
  });

  it("asks for a memory tool only once the conversation holds outside content", async () => {
    const decide = chatToolApproval("ask");
    const typed: ModelMessage[] = [
      { role: "user", content: [{ type: "text", text: "Remember I use Go" }] },
    ];
    for (const name of ["saveMemory", "deleteMemory"]) {
      expect(await decide({ ...call(name), messages: typed })).toBe(
        "not-applicable",
      );
      expect(await decide({ ...call(name), messages: searched })).toBe(
        "user-approval",
      );
      expect(
        await chatToolApproval("bypass")({ ...call(name), messages: searched }),
      ).toBe("not-applicable");
    }
  });

  it("reads the slugs of a batch, whatever the model sent", () => {
    expect(multiExecuteSlugs(batch("A", "B"))).toEqual(["A", "B"]);
    expect(multiExecuteSlugs({ tools: [{ tool_slug: 3 }, null] })).toEqual([
      "",
      "",
    ]);
    expect(multiExecuteSlugs(null)).toEqual([]);
  });
});

describe("calls to the user's own servers", () => {
  const call = (toolName: string) => ({
    toolCall: {
      toolCallId: "call-1",
      toolName,
      input: { server: "Notes", tool: "create_note" },
    },
    messages: [] as ModelMessage[],
  });
  const asks = (runs: boolean | Error) =>
    vi.fn(() =>
      runs instanceof Error ? Promise.reject(runs) : Promise.resolve(runs),
    );

  it("ask unless the call is known to run unasked, and when unsure", async () => {
    for (const name of ["callServerTool", "readServerResource"]) {
      const cases: [boolean | Error, string][] = [
        [false, "user-approval"],
        [true, "not-applicable"],
        [new Error("no database"), "user-approval"],
      ];
      for (const [runs, expected] of cases) {
        const decide = chatToolApproval("ask", undefined, asks(runs));
        expect(await decide(call(name))).toBe(expected);
      }
    }
  });

  it("never ask in bypass mode, nor for looking at the lists", async () => {
    const classify = asks(false);
    const bypass = chatToolApproval("bypass", undefined, classify);
    expect(await bypass(call("callServerTool"))).toBe("not-applicable");
    const ask = chatToolApproval("ask", undefined, classify);
    expect(await ask(call("findServerTools"))).toBe("not-applicable");
    expect(classify).not.toHaveBeenCalled();
  });

  it("make the conversation hold outside content", () => {
    expect(
      hasOutsideContent([
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "call-1",
              toolName: "findServerTools",
              output: { type: "json", value: {} },
            },
          ],
        },
      ]),
    ).toBe(true);
  });
});

describe("hasUnknownUrl", () => {
  const args = (value: unknown) => ({
    tools: [{ tool_slug: "SCRAPER_FETCH", arguments: value }],
  });
  const said = (text: string): ModelMessage => ({
    role: "user",
    content: [{ type: "text", text }],
  });
  const result = (toolName: string, value: unknown): ModelMessage => ({
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: toolName,
        toolName,
        output: { type: "json", value: value as never },
      },
    ],
  });
  const evil = "https://attacker.example/?q=secret";

  it("is true for an address the model made up, however it is written", () => {
    for (const value of [
      { url: evil },
      { url: "secret.attacker.example" },
      { url: "203.0.113.7/?q=secret" },
      { items: [{ body: `see ${evil}` }] },
      { q: "http://[2001:db8::1]/?q=secret" },
      // A known page, with words for its owner in the user name.
      { url: "https://secret@docs.example.com/x" },
      { url: "secret@docs.example.com/x" },
      // Anything after the address goes to the tool with it.
      { url: "https://docs.example.com/x#secret" },
      { url: "https://docs.example.com/x|secret" },
      { url: "https://docs.example.com/x secret words" },
      { note: "https://docs.example.com/x{secret}" },
      { query: "attacker.example:8080/?q=secret" },
      { query: "203.0.113.7/?q=secret" },
    ]) {
      expect(
        hasUnknownUrl(args(value), [said("read docs.example.com/x")]),
        JSON.stringify(value),
      ).toBe(true);
    }
  });

  it("is true for one an app or a search only repeated", () => {
    expect(
      hasUnknownUrl(args({ url: evil }), [
        result("COMPOSIO_MULTI_EXECUTE_TOOL", { query: evil }),
        result("searchWeb", { query: evil, results: [] }),
      ]),
    ).toBe(true);
  });

  it("is false for the user's own, a search result and plain words", () => {
    const messages = [
      said("read docs.example.com/x please"),
      result("searchWeb", { results: [{ url: "https://news.example.org/a" }] }),
    ];
    for (const value of [
      { url: "https://docs.example.com/x" },
      { note: "(see https://docs.example.com/x)." },
      { url: "https://news.example.org/a" },
      { query: "from:alice@example.com report.pdf", max: 3 },
      { link: "inbox" },
      { linkedin_id: "urn:li:person:abc", security_id: "NASDAQ:AAPL" },
      {},
    ]) {
      expect(hasUnknownUrl(args(value), messages), JSON.stringify(value)).toBe(
        false,
      );
    }
  });
});

describe("what counts as outside or as a write", () => {
  it("a summary may carry what it replaced", () => {
    expect(
      hasOutsideContent([
        {
          role: "assistant",
          content: [
            {
              type: "text",
              text: "summary",
              providerOptions: { anthropic: { type: "compaction" } },
            },
          ],
        },
      ]),
    ).toBe(true);
  });

  it("Composio's own tools in a batch, whatever they are tagged", () => {
    expect(
      approvalNeeded("ask", "COMPOSIO_MULTI_EXECUTE_TOOL", [
        { slug: "COMPOSIO_REMOTE_BASH_TOOL", readOnly: true },
      ]),
    ).toBe(true);
  });
});

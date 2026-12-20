import { describe, expect, it } from "vitest";
import {
  askUserInput,
  composioManageConnectionsInput,
  composioMultiExecuteInput,
  composioSearchToolsInput,
  deleteMemoryInput,
  readWebPageInput,
  requestApprovalInput,
  saveMemoryInput,
  searchWebInput,
} from "@/lib/ai/tools/schemas";
import { readMockPrompt } from "./mock-model";
import {
  chunkText,
  detectScenario,
  MOCK_MEMORY,
  MOCK_MEMORY_OFF,
  MOCK_MESSAGE_TOKENS,
  MOCK_PREFIX_TOKENS,
  MOCK_SCENARIOS,
  MOCK_UNCACHED_TOKENS,
  MOCK_WEB_MEMORY,
  mockTitle,
  mockTokens,
  mockUsage,
  scriptFor,
} from "./scenarios";
import { mockPage, mockSearch } from "./web-fixtures";

const prompt = (overrides: Partial<Parameters<typeof scriptFor>[0]>) => ({
  scenario: "default" as const,
  afterTool: false,
  denied: false,
  messageCount: 1,
  attachments: [],
  toolResult: "",
  toolResults: 0,
  ...overrides,
});

describe("mock scenarios", () => {
  it("finds every documented trigger", () => {
    for (const scenario of MOCK_SCENARIOS) {
      expect(detectScenario(`please MOCK:${scenario} now`)).toBe(scenario);
    }
    expect(detectScenario("hello")).toBe("default");
  });

  it("asks permission and follows the answer", () => {
    const ask = scriptFor(prompt({ scenario: "permission" }));
    expect(ask.toolCall?.toolName).toBe("requestApproval");
    expect(requestApprovalInput.safeParse(ask.toolCall?.input).success).toBe(
      true,
    );
    const done = scriptFor(prompt({ scenario: "permission", afterTool: true }));
    expect(done.chunks.join("")).toContain("rewritten draft");
    const declined = scriptFor(
      prompt({ scenario: "permission", afterTool: true, denied: true }),
    );
    expect(declined.chunks.join("")).toContain("I won't rewrite it.");
  });

  it("searches, reads the first result, then cites it", () => {
    const search = scriptFor(prompt({ scenario: "search" }));
    expect(search.toolCall?.toolName).toBe("searchWeb");
    const query = searchWebInput.parse(search.toolCall?.input);
    const results = mockSearch(query);
    const read = scriptFor(
      prompt({
        scenario: "search",
        afterTool: true,
        toolName: "searchWeb",
        toolResult: JSON.stringify(results),
      }),
    );
    expect(read.toolCall?.toolName).toBe("readWebPage");
    const { url } = readWebPageInput.parse(read.toolCall?.input);
    expect(url).toBe(results.results[0]?.url);
    const answer = scriptFor(
      prompt({
        scenario: "search",
        afterTool: true,
        toolName: "readWebPage",
        toolResult: JSON.stringify(mockPage(url)),
      }),
    );
    expect(answer.toolCall).toBeNull();
    expect(answer.chunks.join("")).toContain(`(${url})`);
  });

  it("asks valid questions and repeats the answers back", () => {
    const ask = scriptFor(prompt({ scenario: "question" }));
    expect(ask.toolCall?.toolName).toBe("askUser");
    expect(askUserInput.safeParse(ask.toolCall?.input).success).toBe(true);
    const reply = scriptFor(
      prompt({
        scenario: "question",
        afterTool: true,
        toolResult: JSON.stringify({
          status: "answered",
          answers: [
            {
              id: "audience",
              question: "Who is the page for?",
              status: "answered",
              selected: [{ id: "designers", label: "Designers" }],
            },
            {
              id: "deadline",
              question: "When do you need it?",
              status: "skipped",
            },
          ],
        }),
      }),
    );
    expect(reply.chunks.join("")).toBe(
      "Thanks. Here is what you told me:\n\n- Who is the page for? Designers\n- When do you need it? (skipped)",
    );
  });

  it("chunks text without losing a character", () => {
    const text = "One two  three\n\nfour five six seven";
    expect(chunkText(text).join("")).toBe(text);
  });

  it("reports usage that adds up, with cache reads after the first turn", () => {
    const script = scriptFor({
      scenario: "default",
      afterTool: false,
      denied: false,
      messageCount: 3,
      attachments: [],
      toolResult: "",
      toolResults: 0,
    });
    const usage = mockUsage(3, script);
    expect(usage.cacheRead).toBe(MOCK_PREFIX_TOKENS + 2 * MOCK_MESSAGE_TOKENS);
    expect(usage.cacheWrite).toBe(MOCK_MESSAGE_TOKENS);
    expect(usage.noCache).toBe(MOCK_UNCACHED_TOKENS);
    expect(usage.input).toBe(
      usage.noCache + usage.cacheRead + usage.cacheWrite,
    );
    expect(usage.output).toBe(usage.text + usage.reasoning);
    expect(usage.reasoning).toBe(mockTokens(script.reasoning ?? ""));
    const first = mockUsage(1, script);
    expect(first.cacheRead).toBe(0);
    expect(first.cacheWrite).toBe(MOCK_PREFIX_TOKENS + MOCK_MESSAGE_TOKENS);
  });

  it("titles from the user's words, without triggers", () => {
    expect(
      mockTitle("mock:slow Plan my trip to Lisbon next spring please"),
    ).toBe("Plan my trip to Lisbon next");
    expect(mockTitle("mock:tool")).toBe("New chat");
  });

  it("reads the prompt: scenario, tool results and attachment bytes", () => {
    const prompt = readMockPrompt([
      { role: "system", content: "sys" },
      {
        role: "user",
        content: [
          { type: "text", text: "Send it mock:approval" },
          {
            type: "file",
            mediaType: "application/pdf",
            filename: "a.pdf",
            data: { type: "data", data: new Uint8Array(42) },
          },
        ],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "t1",
            toolName: "sendNoteToSelf",
            input: {},
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "t1",
            toolName: "sendNoteToSelf",
            output: { type: "execution-denied" },
          },
        ],
      },
    ]);
    expect(prompt).toEqual({
      scenario: "approval",
      afterTool: true,
      denied: true,
      messageCount: 3,
      attachments: [
        { filename: "a.pdf", bytes: 42, mediaType: "application/pdf" },
      ],
      toolName: "sendNoteToSelf",
      toolResult: "",
      toolResults: 1,
    });
  });

  it("tells mock:integration-read apart from mock:integration", () => {
    expect(detectScenario("mock:integration-read please")).toBe(
      "integration-read",
    );
    expect(detectScenario("mock:integration please")).toBe("integration");
  });

  it("counts the tool loop's results since the user's message", () => {
    type Message = Parameters<typeof readMockPrompt>[0][number];
    const toolMessage = (id: string): Message => ({
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: "COMPOSIO_SEARCH_TOOLS",
          output: { type: "json", value: { session: { id: "mock" } } },
        },
      ],
    });
    const call = (id: string): Message => ({
      role: "assistant",
      content: [
        {
          type: "tool-call",
          toolCallId: id,
          toolName: "COMPOSIO_SEARCH_TOOLS",
          input: {},
        },
      ],
    });
    const read = readMockPrompt([
      { role: "user", content: [{ type: "text", text: "old mock:tool" }] },
      call("old"),
      toolMessage("old"),
      { role: "user", content: [{ type: "text", text: "now mock:connect" }] },
      call("a"),
      toolMessage("a"),
    ]);
    expect(read.scenario).toBe("connect");
    expect(read.toolResults).toBe(1);
    expect(JSON.parse(read.toolResult)).toEqual({ session: { id: "mock" } });
  });

  it("mock:connect searches, checks the connection, then asks to connect", () => {
    const search = scriptFor(prompt({ scenario: "connect" }));
    expect(search.toolCall?.toolName).toBe("COMPOSIO_SEARCH_TOOLS");
    expect(
      composioSearchToolsInput.safeParse(search.toolCall?.input).success,
    ).toBe(true);
    const manage = scriptFor(
      prompt({
        scenario: "connect",
        afterTool: true,
        toolResults: 1,
        toolResult: JSON.stringify({ session: { id: "mock" } }),
      }),
    );
    expect(manage.toolCall).toEqual({
      toolName: "COMPOSIO_MANAGE_CONNECTIONS",
      input: { toolkits: ["googledocs"], session_id: "mock" },
    });
    expect(
      composioManageConnectionsInput.safeParse(manage.toolCall?.input).success,
    ).toBe(true);
    const output = (status: string) =>
      JSON.stringify({
        connections: [
          { toolkit: "googledocs", name: "Google Docs", logoUrl: null, status },
        ],
        instructions: "…",
      });
    const ask = scriptFor(
      prompt({
        scenario: "connect",
        afterTool: true,
        toolResults: 2,
        toolResult: output("needs-connection"),
      }),
    );
    expect(ask.toolCall).toBeNull();
    expect(ask.chunks.join("")).toContain("Connect Google Docs, then tell me");
    expect(ask.chunks.join("")).not.toMatch(/https?:/);
    const connected = scriptFor(
      prompt({
        scenario: "connect",
        afterTool: true,
        toolResults: 2,
        toolResult: output("connected"),
      }),
    );
    expect(connected.chunks.join("")).toContain("already connected");
  });

  it("mock:integration writes, mock:integration-read reads", () => {
    for (const [scenario, slug] of [
      ["integration", "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN"],
      ["integration-read", "GOOGLEDOCS_SEARCH_DOCUMENTS"],
    ] as const) {
      expect(scriptFor(prompt({ scenario })).toolCall?.toolName).toBe(
        "COMPOSIO_SEARCH_TOOLS",
      );
      const execute = scriptFor(
        prompt({
          scenario,
          afterTool: true,
          toolResults: 1,
          toolResult: JSON.stringify({ session: { id: "mock" } }),
        }),
      );
      expect(execute.toolCall?.toolName).toBe("COMPOSIO_MULTI_EXECUTE_TOOL");
      const input = composioMultiExecuteInput.parse(execute.toolCall?.input);
      expect(input.tools.map((tool) => tool.tool_slug)).toEqual([slug]);
      expect(input.session_id).toBe("mock");
      const answer = scriptFor(
        prompt({ scenario, afterTool: true, toolResults: 2 }),
      );
      expect(answer.toolCall).toBeNull();
      expect(answer.chunks.length).toBeGreaterThan(0);
    }
    const declined = scriptFor(
      prompt({
        scenario: "integration",
        afterTool: true,
        toolResults: 2,
        denied: true,
      }),
    );
    expect(declined.chunks.join("")).toBe(
      "Understood, I did not create the document.",
    );
  });

  it("reads the last memory snapshot, never as a trigger", () => {
    const block =
      "<saved_memories>\n[k3f9a2] Says mock:long a lot.\n</saved_memories>";
    const older = "<saved_memories>\n(none)\n</saved_memories>";
    const read = readMockPrompt([
      {
        role: "user",
        content: [
          { type: "text", text: older },
          { type: "text", text: "hi" },
        ],
      },
      { role: "assistant", content: [{ type: "text", text: "hello" }] },
      {
        role: "user",
        content: [
          { type: "text", text: block },
          { type: "text", text: "mock:recall" },
        ],
      },
    ]);
    expect(read.scenario).toBe("recall");
    expect(read.memoryBlock).toBe(block);
    const answer = scriptFor(read).chunks.join("");
    expect(answer).toContain(block);
    expect(scriptFor(prompt({ scenario: "recall" })).chunks.join("")).toContain(
      "no saved memories",
    );
  });

  it("reads the summary a compacted prompt starts with", () => {
    const summary = "Summary of the conversation: 4 earlier messages.";
    const read = readMockPrompt([
      {
        role: "assistant",
        content: [
          {
            type: "text",
            text: summary,
            providerOptions: {
              anthropic: { type: "compaction", signature: "sig" },
            },
          },
        ],
      },
      { role: "user", content: [{ type: "text", text: "mock:compact" }] },
    ]);
    expect(read.scenario).toBe("compact");
    expect(read.summary).toBe(summary);
    expect(scriptFor(read).chunks.join("")).toContain(summary);
    expect(
      scriptFor(prompt({ scenario: "compact" })).chunks.join(""),
    ).toContain("has not been compacted");
  });

  it("mock:memory saves, then answers", () => {
    const first = scriptFor(prompt({ scenario: "memory" }));
    expect(first.toolCall?.toolName).toBe("saveMemory");
    expect(saveMemoryInput.parse(first.toolCall?.input).content).toBe(
      MOCK_MEMORY,
    );
    const done = scriptFor(
      prompt({
        scenario: "memory",
        afterTool: true,
        toolResults: 1,
        toolResult: JSON.stringify({
          saved: true,
          id: "abc123",
          replaced: false,
        }),
      }),
    );
    expect(done.toolCall).toBeNull();
    expect(done.chunks.join("")).toContain("I'll remember that");
  });

  it("mock:forget deletes the first id of the snapshot", () => {
    const block =
      "<saved_memories>\n[k3f9a2] One.\n[p81xzq] Two.\n</saved_memories>";
    const first = scriptFor(prompt({ scenario: "forget", memoryBlock: block }));
    expect(first.toolCall?.toolName).toBe("deleteMemory");
    expect(deleteMemoryInput.parse(first.toolCall?.input).id).toBe("k3f9a2");
    expect(scriptFor(prompt({ scenario: "forget" })).toolCall).toBeNull();
  });

  it("calls no memory tool when memory is off (the tools not offered)", () => {
    for (const scenario of ["memory", "forget", "remember-web"] as const) {
      const script = scriptFor(
        prompt({
          scenario,
          memoryTools: false,
          memoryBlock: "<saved_memories>\n[k3f9a2] One.\n</saved_memories>",
        }),
      );
      expect(script.toolCall).toBeNull();
      expect(script.chunks.join("")).toBe(MOCK_MEMORY_OFF);
    }
    const tools = (names: string[]) =>
      names.map((name) => ({
        type: "function" as const,
        name,
        inputSchema: {},
      }));
    const user = [
      {
        role: "user" as const,
        content: [{ type: "text" as const, text: "mock:memory" }],
      },
    ];
    expect(readMockPrompt(user, tools(["getCurrentTime"])).memoryTools).toBe(
      false,
    );
    expect(
      readMockPrompt(user, tools(["saveMemory", "deleteMemory"])).memoryTools,
    ).toBe(true);
  });

  it("mock:remember-web searches, then saves in the same run", () => {
    const first = scriptFor(prompt({ scenario: "remember-web" }));
    expect(first.toolCall?.toolName).toBe("searchWeb");
    const second = scriptFor(
      prompt({ scenario: "remember-web", afterTool: true, toolResults: 1 }),
    );
    expect(second.toolCall?.toolName).toBe("saveMemory");
    expect(saveMemoryInput.parse(second.toolCall?.input).content).toBe(
      MOCK_WEB_MEMORY,
    );
    const denied = scriptFor(
      prompt({
        scenario: "remember-web",
        afterTool: true,
        denied: true,
        toolResults: 2,
      }),
    );
    expect(denied.chunks.join("")).toContain("won't save");
  });
});

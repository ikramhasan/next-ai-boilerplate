import { describe, expect, it } from "vitest";
import {
  askUserInput,
  readWebPageInput,
  requestApprovalInput,
  searchWebInput,
} from "@/lib/ai/tools/schemas";
import { readMockPrompt } from "./mock-model";
import {
  chunkText,
  detectScenario,
  MOCK_MESSAGE_TOKENS,
  MOCK_PREFIX_TOKENS,
  MOCK_SCENARIOS,
  MOCK_UNCACHED_TOKENS,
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
    });
  });
});

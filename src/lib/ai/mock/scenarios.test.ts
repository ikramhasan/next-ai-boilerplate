// @vitest-environment node
import { describe, expect, it } from "vitest";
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

describe("mock scenarios", () => {
  it("finds every documented trigger", () => {
    for (const scenario of MOCK_SCENARIOS) {
      expect(detectScenario(`please MOCK:${scenario} now`)).toBe(scenario);
    }
    expect(detectScenario("hello")).toBe("default");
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
      toolResult: "",
    });
  });
});

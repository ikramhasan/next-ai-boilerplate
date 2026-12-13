// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "./system-prompt";
import { runIdOf, summarizeEvent } from "./telemetry";

describe("trace events", () => {
  it("finds the chat run id in the durable context", () => {
    expect(
      runIdOf({ durableContext: { runtimeContext: { runId: "wrun_1" } } }),
    ).toBe("wrun_1");
    expect(runIdOf({ runtimeContext: { runId: "wrun_2" } })).toBe("wrun_2");
    expect(runIdOf({ modelId: "x" })).toBeNull();
  });

  it("keeps metadata and sizes, never payloads", () => {
    const summary = summarizeEvent({
      callId: "call-1",
      stepNumber: 2,
      modelId: "claude-opus-5-5",
      usage: { inputTokens: 10, outputTokens: 20 },
      messages: [{ role: "user", content: "a secret prompt" }],
      text: "a secret answer",
      durableContext: { runtimeContext: { runId: "wrun_1" } },
    });
    expect(JSON.stringify(summary)).not.toContain("secret");
    expect(summary).toMatchObject({
      callId: "call-1",
      stepNumber: 2,
      usage: { inputTokens: 10, outputTokens: 20 },
      payloadBytes: { messages: expect.any(Number), text: 17 },
    });
  });

  it("caps what one event can store", () => {
    const wide: Record<string, string> = {};
    for (let index = 0; index < 200; index++) {
      wide[`field${index}`] = "x".repeat(200);
    }
    expect(JSON.stringify(summarizeEvent(wide)).length).toBeLessThan(4096);
  });
});

describe("system prompt", () => {
  it("holds nothing that changes between requests", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}|\{\{|\$\{/);
  });
});

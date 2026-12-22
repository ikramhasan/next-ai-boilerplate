import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { sharedMessage } from "./shared-message";

const SHARE = "5b0e8f6a-3c2d-4e1f-9a8b-7c6d5e4f3a2b";
const IMAGE = "01937d3a-8f5e-7c41-9b2a-3e4f5a6b7c8d";
const PDF = "01937d3a-8f5e-7c41-9b2a-3e4f5a6b7c8e";
const OWNER_EMAIL = "owner@example.test";

/** A user message with an image and a document, as stored. */
const question = {
  id: "0193a000-0000-7000-8000-000000000001",
  role: "user",
  parts: [
    {
      type: "file",
      mediaType: "image/png",
      filename: "chart.png",
      url: `/api/attachments/${IMAGE}`,
      providerMetadata: { app: { attachmentId: IMAGE } },
    },
    {
      type: "file",
      mediaType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      filename: "Report.docx",
      url: `/api/attachments/${PDF}`,
    },
    { type: "text", text: "What time is it, and email me the summary." },
  ],
} as unknown as ChatUIMessage;

/** An assistant message as stored after a turn (see stream-fixture.json). */
const answer = {
  id: "0193a000-0000-7000-8000-000000000002",
  role: "assistant",
  metadata: {
    runId: "wrun_01M9RS31NDEKJD4D9NMS239EH3",
    requestedModel: "claude-opus-5-6",
    effort: "medium",
    status: "completed",
    finishReason: "stop",
    reasoningMs: [1200],
    usage: {
      model: "claude-opus-5-6",
      inputTokens: 24,
      cacheReadTokens: 3580,
      cacheWriteTokens: 360,
      outputTokens: 95,
      reasoningTokens: 12,
      totalTokens: 4059,
      cost: 0.004512,
      costNanoUsd: 4_512_000,
      creditMicros: 580_000,
      currency: "USD",
      modelCalls: 2,
      toolCalls: 2,
      contextTokens: 3964,
    },
  },
  parts: [
    { type: "step-start" },
    {
      type: "reasoning",
      text: "The user wants the time; I should call the tool.",
      state: "done",
      providerMetadata: { anthropic: { signature: "mock-signature-b4u784zp" } },
    },
    {
      type: "text",
      text: "Let me check the current time.",
      state: "done",
      providerMetadata: { anthropic: { citations: [] } },
    },
    {
      type: "tool-getCurrentTime",
      toolCallId: "toolu_mock_b4u784zp",
      state: "output-available",
      input: {},
      output: {
        timeZone: "America/Denver",
        iso: "2026-12-13T22:41:32.701Z",
        local: "Sunday, 13 December 2026 at 15:41",
        utcOffset: "GMT-07:00",
        userTimeZone: true,
      },
      callProviderMetadata: { anthropic: { caller: { type: "direct" } } },
    },
    { type: "step-start" },
    {
      type: "tool-sendNoteToSelf",
      toolCallId: "toolu_mock_note",
      state: "output-available",
      input: { subject: "Summary", body: "Three points." },
      output: { sent: true, to: OWNER_EMAIL, sentAt: "2026-12-13T22:42:00Z" },
      approval: { id: "approval-1", approved: true, signature: "sig" },
    },
    {
      type: "dynamic-tool",
      toolName: "mcp_lookup",
      toolCallId: "toolu_dyn",
      state: "output-available",
      input: { q: OWNER_EMAIL },
      output: { owner: OWNER_EMAIL },
    },
    {
      type: "source-url",
      sourceId: "s1",
      url: "https://internal.example/doc",
    },
    { type: "data-usage", data: { costNanoUsd: 1 } },
    { type: "some-future-part", secret: OWNER_EMAIL },
    {
      type: "text",
      text: "It is 15:41. I sent you the summary.",
      state: "done",
    },
  ],
} as unknown as ChatUIMessage;

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) {
      keysOf(entry, into);
    }
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      into.add(key);
      keysOf(entry, into);
    }
  }
  return into;
}

describe("sharedMessage", () => {
  const shared = [question, answer].map((message) =>
    sharedMessage(message, SHARE),
  );
  const json = JSON.stringify(shared);
  const keys = keysOf(shared);

  it("carries no usage, credits, run or model", () => {
    for (const key of [
      "usage",
      "creditMicros",
      "contextPercent",
      "costNanoUsd",
      "totalTokens",
      "runId",
      "requestedModel",
      "effort",
      "model",
    ]) {
      expect(keys.has(key), key).toBe(false);
    }
    expect(shared[1]?.metadata).toEqual({
      status: "completed",
      finishReason: "stop",
      reasoningMs: [1200],
    });
  });

  it("carries no provider metadata or signatures", () => {
    for (const key of [
      "providerMetadata",
      "callProviderMetadata",
      "resultProviderMetadata",
      "signature",
    ]) {
      expect(keys.has(key), key).toBe(false);
    }
    expect(json).not.toContain("mock-signature");
  });

  it("never contains the owner's email address", () => {
    expect(json).not.toContain(OWNER_EMAIL);
  });

  it("never contains the owner's attachment URLs", () => {
    expect(json).not.toContain("/api/attachments/");
  });

  it("does not tell the owner's time zone", () => {
    expect(json).not.toContain("America/Denver");
    expect(json).not.toContain("GMT-07:00");
    expect(json).not.toContain("userTimeZone");
  });

  it("drops part types it does not know", () => {
    const types = new Set(
      shared.flatMap((message) => message.parts.map((part) => part.type)),
    );
    expect([...types].sort()).toEqual([
      "file",
      "reasoning",
      "step-start",
      "text",
      "tool-getCurrentTime",
      "tool-sendNoteToSelf",
    ]);
  });

  it("drops the owner's saved memories from a user message", () => {
    const memories = "<saved_memories>[m1] Lives in Dhaka</saved_memories>";
    const message = sharedMessage(
      {
        id: "u-memory",
        role: "user",
        parts: [
          { type: "data-memory", data: { text: memories } },
          { type: "text", text: "Plan my weekend" },
        ],
      },
      SHARE,
    );
    expect(message.parts).toEqual([{ type: "text", text: "Plan my weekend" }]);
    expect(JSON.stringify(message)).not.toContain("Dhaka");
  });

  it("rewrites an image to the share's URL and keeps a document's name only", () => {
    expect(shared[0]?.parts.slice(0, 2)).toEqual([
      {
        type: "file",
        mediaType: "image/png",
        filename: "chart.png",
        url: `/api/share/${SHARE}/attachments/${IMAGE}`,
      },
      {
        type: "file",
        mediaType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename: "Report.docx",
        url: "",
      },
    ]);
    expect(json).not.toContain(PDF);
  });

  it("gives an image that is not one of our attachments no URL", () => {
    const message = {
      id: "m",
      role: "user",
      parts: [
        {
          type: "file",
          mediaType: "image/png",
          url: "data:image/png;base64,AAAA",
        },
        {
          type: "file",
          mediaType: "image/png",
          url: `https://evil.example/api/attachments/${IMAGE}`,
        },
      ],
    } as unknown as ChatUIMessage;
    expect(
      sharedMessage(message, SHARE).parts.map((part) =>
        part.type === "file" ? part.url : null,
      ),
    ).toEqual(["", ""]);
  });

  it("keeps the conversation's words", () => {
    expect(shared[0]?.parts[2]).toEqual({
      type: "text",
      text: "What time is it, and email me the summary.",
    });
    expect(shared[1]?.parts).toContainEqual({
      type: "reasoning",
      text: "The user wants the time; I should call the tool.",
      state: "done",
    });
    expect(shared[1]?.parts.at(-1)).toEqual({
      type: "text",
      text: "It is 15:41. I sent you the summary.",
      state: "done",
    });
  });

  it("leaves a message without metadata without it, and the stored one unchanged", () => {
    expect(shared[0]).not.toHaveProperty("metadata");
    expect(JSON.stringify(answer)).toContain(OWNER_EMAIL);
  });

  it("skips malformed parts", () => {
    const message = {
      id: "m",
      role: "assistant",
      parts: [
        null,
        "text",
        { type: 5 },
        { type: "text" },
        { type: "file", url: "/x" },
        { type: "text", text: "ok", state: "weird" },
      ],
    } as unknown as ChatUIMessage;
    expect(sharedMessage(message, SHARE).parts).toEqual([
      { type: "text", text: "ok" },
    ]);
  });
});

describe("files in an answer's text", () => {
  it("get the share's address, in text and reasoning", () => {
    const text = `![Sales](/api/attachments/${IMAGE})\n\n[Report.pdf](/api/attachments/${PDF})`;
    const shared = sharedMessage(
      {
        id: "0193a000-0000-7000-8000-000000000003",
        role: "assistant",
        parts: [
          { type: "reasoning", text },
          { type: "text", text },
        ],
      } as unknown as ChatUIMessage,
      SHARE,
    );
    const expected = `![Sales](/api/share/${SHARE}/attachments/${IMAGE})\n\n[Report.pdf](/api/share/${SHARE}/attachments/${PDF})`;
    expect(shared.parts).toEqual([
      { type: "reasoning", text: expected },
      { type: "text", text: expected },
    ]);
  });
});

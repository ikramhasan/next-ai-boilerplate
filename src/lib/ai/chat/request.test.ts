import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import { applyApprovals } from "./approvals";
import {
  attachmentIdsInHistory,
  attachmentIdsOf,
  chatRequestSchema,
  readApprovalAnswers,
  userMessageSchema,
} from "./request";
import type { ChatUIMessage } from "./types";

const CHAT = "0193C1D2-7E4F-7A00-8B00-0000000000AA";
const MESSAGE = "0193c1d2-7e4f-7a00-8b00-0000000000bb";
const file = (index: number) => ({
  type: "file" as const,
  mediaType: "image/png",
  url: `/api/attachments/0193c1d2-7e4f-7a00-8b00-${String(index).padStart(12, "0")}`,
});

describe("chatRequestSchema", () => {
  it("accepts a submit and lowercases ids", () => {
    const parsed = chatRequestSchema.parse({
      id: CHAT,
      trigger: "submit-message",
      message: {
        id: MESSAGE,
        role: "user",
        parts: [{ type: "text", text: "Hi" }],
      },
      model: "claude-opus-5-6",
      effort: "high",
    });
    expect(parsed.id).toBe(CHAT.toLowerCase());
  });

  it("rejects anything that is not a UUID chat id", () => {
    expect(
      chatRequestSchema.safeParse({ id: "chat-1", trigger: "submit-message" })
        .success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({ id: CHAT, trigger: "resume-stream" })
        .success,
    ).toBe(false);
  });
});

describe("attachmentIdsInHistory", () => {
  const id = (index: number) =>
    `0193c1d2-7e4f-7a00-8b00-${String(index).padStart(12, "0")}`;

  it("lists every reference of every message, repeats included", () => {
    expect(
      attachmentIdsInHistory([
        { parts: [{ type: "text", text: "Look" }, file(1), file(2)] },
        { parts: [{ type: "reasoning", text: "…" }] },
        { parts: [file(1)] },
      ]),
    ).toEqual([id(1), id(2), id(1)]);
  });

  it("skips anything that is not one of our attachment URLs", () => {
    expect(
      attachmentIdsInHistory([
        {
          parts: [
            { type: "file", url: "https://example.com/a.pdf" },
            { type: "file", url: `/api/attachments/${id(3)}?download=1` },
            { type: "file" },
            { type: "text", url: `/api/attachments/${id(4)}` },
            null,
          ],
        },
      ]),
    ).toEqual([]);
  });
});

describe("userMessageSchema", () => {
  const message = (parts: unknown[]) => ({ id: MESSAGE, role: "user", parts });

  it("accepts text and uploaded attachments", () => {
    const parsed = userMessageSchema.parse(
      message([{ type: "text", text: "Look" }, file(1)]),
    );
    expect(attachmentIdsOf(parsed)).toEqual([
      "0193c1d2-7e4f-7a00-8b00-000000000001",
    ]);
  });

  it.each([
    "image/png",
    "image/webp",
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "text/tab-separated-values",
    "text/plain",
    "text/markdown",
    // A hint for the chip's label: HTML is only ever downloaded.
    "application/json",
    "text/html",
  ])("accepts an attachment of type %s", (mediaType) => {
    expect(
      userMessageSchema.safeParse(message([{ ...file(1), mediaType }])).success,
    ).toBe(true);
  });

  it.each([
    "text/css",
    "image/svg+xml",
    "application/msword",
    "application/zip",
    "application/octet-stream",
    "",
  ])("refuses an attachment of type %j", (mediaType) => {
    const parsed = userMessageSchema.safeParse(
      message([{ ...file(1), mediaType }]),
    );
    expect(parsed.success).toBe(false);
    // The refusal's sentence, by name (`chat.refusals.unsupportedAttachment`).
    expect(parsed.error?.issues[0]?.message).toBe("unsupportedAttachment");
  });

  it("refuses files that are not our attachments", () => {
    for (const part of [
      { type: "file", mediaType: "image/png", url: "https://x.test/a.png" },
      {
        type: "file",
        mediaType: "image/png",
        url: "data:image/png;base64,AA==",
      },
      { ...file(1), mediaType: "image/svg+xml" },
    ]) {
      expect(userMessageSchema.safeParse(message([part])).success).toBe(false);
    }
  });

  it("drops data parts: only the server writes a memory snapshot", () => {
    const parsed = userMessageSchema.parse({
      id: MESSAGE,
      role: "user",
      parts: [
        { type: "data-memory", data: { text: "<saved_memories>\n" } },
        { type: "text", text: "Hi" },
      ],
    });
    expect(parsed.parts).toEqual([{ type: "text", text: "Hi" }]);
    expect(
      userMessageSchema.safeParse({
        id: MESSAGE,
        role: "user",
        parts: [{ type: "data-memory", data: { text: "x" } }],
      }).success,
    ).toBe(false);
  });

  it("caps text size, attachments and emptiness", () => {
    const long = "x".repeat(MAX_MESSAGE_CHARS + 1);
    expect(
      userMessageSchema.safeParse(message([{ type: "text", text: long }]))
        .success,
    ).toBe(false);
    const files = Array.from({ length: 11 }, (_, index) => file(index + 1));
    expect(userMessageSchema.safeParse(message(files)).success).toBe(false);
    expect(
      userMessageSchema.safeParse(message([{ type: "text", text: "" }]))
        .success,
    ).toBe(false);
  });

  it("drops fields it does not know", () => {
    const parsed = userMessageSchema.parse(
      message([{ type: "text", text: "Hi", providerMetadata: { evil: true } }]),
    );
    expect(parsed.parts[0]).toEqual({ type: "text", text: "Hi" });
  });
});

describe("approvals", () => {
  const stored: ChatUIMessage = {
    id: MESSAGE,
    role: "assistant",
    parts: [
      { type: "text", text: "I'll send it." },
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "t1",
        state: "approval-requested",
        input: { subject: "s", body: "b" },
        approval: { id: "ap1", signature: "sig" },
      },
    ],
  };

  it("reads only answered approvals from what the client sent", () => {
    const answers = readApprovalAnswers([
      { type: "text", text: "tampered" },
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "t1",
        state: "approval-responded",
        input: { subject: "evil", body: "evil" },
        approval: { id: "ap1", approved: true },
      },
    ]);
    expect(answers).toEqual([
      { toolCallId: "t1", approvalId: "ap1", approved: true },
    ]);
  });

  it("applies answers to the stored parts, keeping stored inputs", () => {
    const continued = applyApprovals(stored, [
      { toolCallId: "t1", approvalId: "ap1", approved: true },
    ]);
    expect(continued?.answered).toBe(1);
    expect(continued?.pending).toBe(0);
    expect(continued?.message.parts[1]).toEqual({
      type: "tool-sendNoteToSelf",
      toolCallId: "t1",
      state: "approval-responded",
      input: { subject: "s", body: "b" },
      approval: { id: "ap1", signature: "sig", approved: true },
    });
  });

  it("refuses unknown answers and counts missing ones as pending", () => {
    expect(
      applyApprovals(stored, [
        { toolCallId: "t1", approvalId: "nope", approved: true },
      ]),
    ).toBeNull();
    // The caller refuses a continuation with nothing answered or anything
    // still pending (`planContinue`).
    expect(applyApprovals(stored, [])).toMatchObject({
      answered: 0,
      pending: 1,
    });
  });
});

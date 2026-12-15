import { describe, expect, it } from "vitest";
import { cleanHistory, toModelHistory } from "./history";
import type { ChatUIMessage } from "./types";

const ATTACHMENT = "0193c1d2-7e4f-7a00-8b00-000000000001";

const signed = { anthropic: { signature: "sig" } };

function assistant(parts: unknown[]): ChatUIMessage {
  return {
    id: "a1",
    role: "assistant",
    parts: parts as ChatUIMessage["parts"],
  };
}

describe("cleanHistory", () => {
  it("keeps completed turns exactly as stored", () => {
    const messages: ChatUIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Hi" }] },
      assistant([
        { type: "step-start" },
        {
          type: "reasoning",
          text: "thinking",
          state: "done",
          providerMetadata: signed,
        },
        { type: "text", text: "Hello", state: "done" },
      ]),
    ];
    expect(cleanHistory(messages)).toEqual(
      messages.map(({ id, role, parts }) => ({ id, role, parts })),
    );
  });

  it("drops unsigned reasoning and tool calls without a result", () => {
    const [cleaned] = cleanHistory([
      assistant([
        { type: "step-start" },
        { type: "reasoning", text: "cut off", state: "streaming" },
        { type: "text", text: "Partial", state: "streaming" },
        {
          type: "tool-getCurrentTime",
          toolCallId: "t1",
          state: "input-available",
          input: { timeZone: "UTC" },
        },
        {
          type: "tool-getCurrentTime",
          toolCallId: "t2",
          state: "input-streaming",
        },
      ]),
    ]);
    expect(cleaned?.parts).toEqual([
      { type: "step-start" },
      { type: "text", text: "Partial", state: "streaming" },
    ]);
  });

  it("turns an unanswered approval into a denial", () => {
    const [cleaned] = cleanHistory([
      assistant([
        {
          type: "tool-sendNoteToSelf",
          toolCallId: "t1",
          state: "approval-requested",
          input: { subject: "s", body: "b" },
          approval: { id: "ap1", signature: "x" },
        },
      ]),
    ]);
    expect(cleaned?.parts[0]).toMatchObject({
      state: "output-denied",
      approval: { id: "ap1", approved: false },
    });
  });

  it("sends questions the user moved on from as dismissed", async () => {
    const question = {
      type: "tool-askUser",
      toolCallId: "q1",
      state: "input-available",
      input: {
        questions: [{ id: "when", question: "When?", type: "text" }],
      },
    };
    const messages: ChatUIMessage[] = [
      assistant([question]),
      { id: "u2", role: "user", parts: [{ type: "text", text: "Never mind" }] },
    ];
    expect(cleanHistory(messages)[0]?.parts[0]).toEqual({
      ...question,
      state: "output-available",
      output: { status: "dismissed", answers: [] },
    });
    // Every tool call reaches the model with a result.
    const model = await toModelHistory(messages);
    expect(model.map((message) => message.role)).toEqual([
      "assistant",
      "tool",
      "user",
    ]);
  });

  it("keeps the answers of the message an approval run continues", () => {
    const answered = assistant([
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "t1",
        state: "approval-responded",
        input: { subject: "s", body: "b" },
        approval: { id: "ap1", approved: true },
      },
    ]);
    expect(cleanHistory([answered], { continuing: true })[0]?.parts).toEqual(
      answered.parts,
    );
    // Not continuing: an approval that never ran has no result to send.
    expect(cleanHistory([answered])).toEqual([]);
  });

  it("skips an assistant message left with nothing", () => {
    expect(
      cleanHistory([
        assistant([{ type: "step-start" }, { type: "text", text: "" }]),
      ]),
    ).toEqual([]);
  });

  it("turns attachment URLs into references and drops foreign URLs", () => {
    const [cleaned] = cleanHistory([
      {
        id: "u1",
        role: "user",
        parts: [
          {
            type: "file",
            mediaType: "image/png",
            url: `/api/attachments/${ATTACHMENT}`,
          },
          {
            type: "file",
            mediaType: "image/png",
            url: "https://evil.example.com/x.png",
          },
          { type: "text", text: "What is this?" },
        ],
      },
    ]);
    expect(cleaned?.parts).toEqual([
      {
        type: "file",
        mediaType: "image/png",
        url: `app-attachment://${ATTACHMENT}`,
      },
      { type: "text", text: "What is this?" },
    ]);
  });

  it("is deterministic, so the model input is the same every turn", async () => {
    const messages: ChatUIMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "text", text: "Hi" },
          {
            type: "file",
            mediaType: "application/pdf",
            filename: "a.pdf",
            url: `/api/attachments/${ATTACHMENT}`,
          },
        ],
      },
      assistant([
        {
          type: "reasoning",
          text: "r",
          state: "done",
          providerMetadata: signed,
        },
        { type: "text", text: "Hello", state: "done" },
      ]),
      { id: "u2", role: "user", parts: [{ type: "text", text: "Again" }] },
    ];
    const first = await toModelHistory(messages);
    const second = await toModelHistory(structuredClone(messages));
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify(first)).toContain(`app-attachment://${ATTACHMENT}`);
    expect(JSON.stringify(first)).not.toContain("/api/attachments/");
  });
});

describe("memory snapshots in the history", () => {
  const SNAPSHOT = "<saved_memories>\n[k3f9a2] Works in Go.\n</saved_memories>";
  const messages: ChatUIMessage[] = [
    {
      id: "u1",
      role: "user",
      parts: [
        { type: "data-memory", data: { text: SNAPSHOT } },
        { type: "text", text: "Hi" },
      ],
    },
  ];

  it("keeps the part and drops other data parts", () => {
    const withOther = [
      {
        ...messages[0],
        parts: [
          ...(messages[0]?.parts ?? []),
          { type: "data-other", data: { text: "x" } },
        ],
      },
    ] as ChatUIMessage[];
    expect(cleanHistory(withOther)[0]?.parts).toEqual(messages[0]?.parts);
  });

  it("sends the stored text verbatim as a text part, in its position", async () => {
    const model = await toModelHistory(messages);
    expect(model).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: SNAPSHOT },
          { type: "text", text: "Hi" },
        ],
      },
    ]);
  });
});

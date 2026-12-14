import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { readyToContinue } from "./auto-send";

const question = (state: string) => ({
  type: "tool-askUser",
  toolCallId: "q1",
  state,
  input: { questions: [{ id: "when", question: "When?", type: "text" }] },
  ...(state === "output-available"
    ? { output: { status: "answered", answers: [] } }
    : {}),
});

function message(
  parts: unknown[],
  status?: string,
  role: "assistant" | "user" = "assistant",
): ChatUIMessage {
  return {
    id: "m1",
    role,
    parts: parts as ChatUIMessage["parts"],
    ...(status ? { metadata: { status } } : {}),
  } as ChatUIMessage;
}

const ready = (...messages: ChatUIMessage[]) => readyToContinue({ messages });

describe("readyToContinue", () => {
  it("sends once every question of a waiting message is answered", () => {
    expect(
      ready(
        message(
          [{ type: "step-start" }, question("output-available")],
          "awaiting-input",
        ),
      ),
    ).toBe(true);
    expect(
      ready(
        message(
          [
            { type: "step-start" },
            question("output-available"),
            { ...question("input-available"), toolCallId: "q2" },
          ],
          "awaiting-input",
        ),
      ),
    ).toBe(false);
  });

  it("waits for an approval asked in the same step", () => {
    const approval = {
      type: "tool-sendNoteToSelf",
      toolCallId: "t1",
      state: "approval-requested",
      input: {},
      approval: { id: "ap1" },
    };
    expect(
      ready(
        message(
          [{ type: "step-start" }, question("output-available"), approval],
          "awaiting-input",
        ),
      ),
    ).toBe(false);
    expect(
      ready(
        message(
          [
            { type: "step-start" },
            question("output-available"),
            {
              ...approval,
              state: "approval-responded",
              approval: { id: "ap1", approved: true },
            },
          ],
          "awaiting-input",
        ),
      ),
    ).toBe(true);
  });

  it("never resends a message that is not waiting for answers", () => {
    // A finished turn that ended on tool results (failed, or out of steps).
    const ended = [
      { type: "step-start" },
      question("output-available"),
      {
        type: "tool-getCurrentTime",
        toolCallId: "t1",
        state: "output-available",
        input: { timeZone: "UTC" },
        output: {},
      },
    ];
    expect(ready(message(ended, "failed"))).toBe(false);
    expect(ready(message(ended, "completed"))).toBe(false);
    expect(ready(message(ended))).toBe(false);
    expect(
      ready(message([{ type: "text", text: "hi" }], undefined, "user")),
    ).toBe(false);
    expect(ready()).toBe(false);
  });
});

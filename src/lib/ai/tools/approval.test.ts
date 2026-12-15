import type { ModelMessage } from "ai";
import { describe, expect, it, vi } from "vitest";
import {
  approvalNeeded,
  chatToolApproval,
  hasApprovalRequest,
  multiExecuteSlugs,
  type ToolWriteClass,
} from "./approval";

const read = (slug: string): ToolWriteClass => ({ slug, readOnly: true });
const write = (slug: string): ToolWriteClass => ({ slug, readOnly: false });

describe("approvalNeeded", () => {
  it("asks for the two approval tools in ask mode, never in bypass", () => {
    for (const name of ["sendNoteToSelf", "requestApproval"]) {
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

  it("reads the slugs of a batch, whatever the model sent", () => {
    expect(multiExecuteSlugs(batch("A", "B"))).toEqual(["A", "B"]);
    expect(multiExecuteSlugs({ tools: [{ tool_slug: 3 }, null] })).toEqual([
      "",
      "",
    ]);
    expect(multiExecuteSlugs(null)).toEqual([]);
  });
});

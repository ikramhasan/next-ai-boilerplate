import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { adoption, shouldAdopt } from "./chat-session";

function message(
  id: string,
  status?: NonNullable<ChatUIMessage["metadata"]>["status"],
  parts = 1,
): ChatUIMessage {
  return {
    id,
    role: id.startsWith("u") ? "user" : "assistant",
    parts: Array.from({ length: parts }, () => ({
      type: "text" as const,
      text: "x",
    })),
    metadata: status ? { status } : undefined,
  };
}

describe("shouldAdopt", () => {
  it("adopts the server's copy when this tab has nothing", () => {
    expect(shouldAdopt([], [message("u1")])).toBe(true);
  });

  it("keeps what this tab streamed when the server copy is behind", () => {
    const client = [message("u1"), message("a1", "completed")];
    expect(shouldAdopt(client, [message("u1")])).toBe(false);
  });

  it("keeps a finished answer the server is still saving", () => {
    const client = [message("u1"), message("a1", "completed", 3)];
    const server = [message("u1"), message("a1", "streaming", 0)];
    expect(shouldAdopt(client, server)).toBe(false);
  });

  it("adopts a newer server copy (another tab, a finished run)", () => {
    const client = [message("u1"), message("a1", "streaming")];
    const server = [message("u1"), message("a1", "completed", 2)];
    expect(shouldAdopt(client, server)).toBe(true);
    expect(
      shouldAdopt(client, [
        ...server,
        message("u2"),
        message("a2", "streaming"),
      ]),
    ).toBe(true);
  });

  it("adopts a switched branch", () => {
    const client = [message("u1"), message("a1", "completed")];
    const server = [message("u1"), message("a2", "completed")];
    expect(shouldAdopt(client, server)).toBe(true);
  });

  it("leaves an identical copy alone", () => {
    const client = [message("u1"), message("a1", "completed")];
    expect(shouldAdopt(client, [...client])).toBe(false);
  });
});

describe("adoption", () => {
  const ids = (list: readonly ChatUIMessage[] | undefined) =>
    list?.map((item) => item.id);
  const history = [
    message("u1"),
    message("a1", "completed"),
    message("u2"),
    message("a2", "completed"),
  ];
  const end = [message("u3"), message("a3", "completed")];

  it("joins the rest above the end, keeping what is shown", () => {
    const result = adoption(end, false, [...history, ...end], true);
    expect(ids(result?.messages)).toEqual(["u1", "a1", "u2", "a2", "u3", "a3"]);
    expect(result?.whole).toBe(true);
    // The shown messages themselves stay (their rows do not render again).
    expect(result?.messages[4]).toBe(end[0]);
    expect(result?.messages[5]).toBe(end[1]);
  });

  it("keeps a question sent and answered before the rest arrived", () => {
    const client = [...end, message("u4"), message("a4", "completed")];
    // Fetched before the turn was saved: behind what this tab shows.
    const result = adoption(client, false, [...history, ...end], true);
    expect(ids(result?.messages)).toEqual([
      "u1",
      "a1",
      "u2",
      "a2",
      "u3",
      "a3",
      "u4",
      "a4",
    ]);
    expect(result?.whole).toBe(true);
  });

  it("takes the server's copy when it is newer than the end shown", () => {
    const client = [message("u3"), message("a3", "streaming")];
    const server = [...history, message("u3"), message("a3", "completed", 2)];
    const result = adoption(client, false, server, true);
    expect(result?.messages).toEqual(server);
    expect(result?.messages).not.toBe(server);
    expect(result?.whole).toBe(true);
  });

  it("takes the server's copy when the end shown is not on its branch", () => {
    const server = [...history, message("u9"), message("a9", "completed")];
    const result = adoption(end, false, server, true);
    expect(ids(result?.messages)).toEqual(ids(server));
    expect(result?.whole).toBe(true);
  });

  it("never lets an end-only copy replace a whole conversation", () => {
    expect(adoption([...history, ...end], true, end, false)).toBeNull();
    expect(adoption(end, true, [message("u3")], false)).toBeNull();
  });

  it("follows the usual rule between two ends or two wholes", () => {
    const newer = [message("u3"), message("a3", "completed", 3)];
    const partial = adoption(end, false, newer, false);
    expect(partial?.messages).toEqual(newer);
    expect(partial?.whole).toBe(false);
    expect(adoption(end, false, end, false)).toBeNull();
    const whole = [...history, ...end];
    expect(adoption(whole, true, whole, true)).toBeNull();
    expect(adoption(whole, true, [...whole, message("u4")], true)?.whole).toBe(
      true,
    );
  });

  it("takes the whole copy when nothing is shown", () => {
    const whole = [...history, ...end];
    expect(adoption([], false, whole, true)?.messages).toEqual(whole);
  });
});

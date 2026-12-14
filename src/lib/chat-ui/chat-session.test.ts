import { describe, expect, it } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { shouldAdopt } from "./chat-session";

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

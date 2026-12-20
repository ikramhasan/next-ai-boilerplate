// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestBody, resilientFetch } from "./transport";

afterEach(() => {
  vi.useRealTimers();
});

describe("resilientFetch", () => {
  it("retries a reconnect through network errors and 5xx, reporting attempts", async () => {
    vi.useFakeTimers();
    const responses = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.resolve(new Response("down", { status: 503 })),
      () => Promise.resolve(new Response("ok", { status: 200 })),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => (responses.shift() ?? responses[0])?.()),
    );
    const retrying = vi.fn();
    const recovered = vi.fn();
    const pending = resilientFetch({ retrying, recovered })(
      "/api/chat/x/stream",
    );
    await vi.runAllTimersAsync();
    const response = await pending;
    expect(response.status).toBe(200);
    expect(retrying.mock.calls.map((call) => call[0])).toEqual([1, 2]);
    expect(recovered).toHaveBeenCalledOnce();
  });

  it("does not retry a POST", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const retrying = vi.fn();
    await expect(
      resilientFetch({ retrying, recovered: vi.fn() })("/api/chat", {
        method: "POST",
      }),
    ).rejects.toThrow("Failed to fetch");
    expect(retrying).not.toHaveBeenCalled();
  });

  it("gives up after the window", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const pending = resilientFetch(
      { retrying: vi.fn(), recovered: vi.fn() },
      5000,
    )("/x");
    const check = expect(pending).rejects.toThrow("Failed to fetch");
    await vi.runAllTimersAsync();
    await check;
  });
});

describe("requestBody", () => {
  const selection = () => ({
    model: "claude-sonnet-5-5" as never,
    effort: "medium" as never,
  });
  const user = (id: string) => ({
    id,
    role: "user" as const,
    parts: [{ type: "text" as const, text: "hi" }],
  });

  it("sends an edited message with the id of the one it replaces", () => {
    const edits = new Map([["new", "old"]]);
    const body = requestBody(
      { selection, editOf: (id) => edits.get(id) },
      { id: "chat", messages: [user("new")], trigger: "submit-message" },
    );
    expect(body.message?.id).toBe("new");
    expect(body.editOf).toBe("old");
  });

  it("sends a plain message without editOf", () => {
    const body = requestBody(
      { selection, editOf: () => undefined },
      { id: "chat", messages: [user("a")], trigger: "submit-message" },
    );
    expect(body).not.toHaveProperty("editOf");
  });

  it("never sends editOf with a regenerate", () => {
    const body = requestBody(
      { selection, editOf: () => "old" },
      {
        id: "chat",
        messages: [user("a")],
        trigger: "regenerate-message",
        messageId: "a",
      },
    );
    expect(body.messageId).toBe("a");
    expect(body).not.toHaveProperty("editOf");
    expect(body).not.toHaveProperty("message");
  });
});

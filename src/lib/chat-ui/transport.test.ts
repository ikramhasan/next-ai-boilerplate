// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { partsToSend, requestBody, resilientFetch } from "./transport";

afterEach(() => {
  vi.useRealTimers();
});

describe("partsToSend", () => {
  it("sends an assistant message's answers only", () => {
    const approval = {
      type: "tool-sendNoteToSelf",
      toolCallId: "a",
      state: "approval-responded",
      input: { subject: "s", body: "b" },
      approval: { id: "ap", approved: true },
    };
    const answers = {
      type: "tool-askUser",
      toolCallId: "q",
      state: "output-available",
      input: { questions: [] },
      output: { status: "dismissed" },
    };
    const parts = [
      { type: "step-start" },
      { type: "text", text: "x" },
      { type: "tool-searchWeb", toolCallId: "w", state: "output-available" },
      approval,
      answers,
    ];
    const message = { id: "m", role: "assistant", parts };
    expect(partsToSend(message as unknown as ChatUIMessage)).toEqual([
      approval,
      answers,
    ]);
    const user = { ...message, role: "user" } as unknown as ChatUIMessage;
    expect(partsToSend(user)).toBe(user.parts);
  });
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

  it("does not retry a POST to anything but the chat", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const retrying = vi.fn();
    await expect(
      resilientFetch({ retrying, recovered: vi.fn() })("/api/chats/x/share", {
        method: "POST",
      }),
    ).rejects.toThrow("Failed to fetch");
    expect(retrying).not.toHaveBeenCalled();
  });

  it("sends a chat POST twice more after network errors, 1.5 s apart at least", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (): Promise<Response> => Promise.reject(new TypeError("Failed to fetch")),
    );
    fetchMock
      .mockImplementationOnce(() =>
        Promise.reject(new TypeError("Failed to fetch")),
      )
      .mockImplementationOnce(() =>
        Promise.reject(new TypeError("Failed to fetch")),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(new Response("ok", { status: 200 })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const retrying = vi.fn();
    const recovered = vi.fn();
    const pending = resilientFetch({ retrying, recovered })("/api/chat", {
      method: "POST",
      body: "{}",
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Coming back online does not cut the wait short.
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.runAllTimersAsync();
    const response = await pending;
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(retrying.mock.calls.map((call) => call[0])).toEqual([1, 2]);
    expect(recovered).toHaveBeenCalledOnce();
  });

  it("gives a chat POST up after two retries", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    vi.stubGlobal("fetch", fetchMock);
    const pending = resilientFetch({ retrying: vi.fn(), recovered: vi.fn() })(
      "/api/chat",
      { method: "POST" },
    );
    const check = expect(pending).rejects.toThrow("Failed to fetch");
    await vi.runAllTimersAsync();
    await check;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never retries a chat POST that got an answer", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response("down", { status: 503 })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const retrying = vi.fn();
    const response = await resilientFetch({ retrying, recovered: vi.fn() })(
      "/api/chat",
      { method: "POST" },
    );
    expect(response.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(retrying).not.toHaveBeenCalled();
  });

  it("stops retrying a chat POST when it is aborted", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const pending = resilientFetch({ retrying: vi.fn(), recovered: vi.fn() })(
      "/api/chat",
      { method: "POST", signal: controller.signal },
    );
    const check = expect(pending).rejects.toThrow("Aborted");
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    await check;
    await vi.runAllTimersAsync();
    expect(fetchMock).toHaveBeenCalledOnce();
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

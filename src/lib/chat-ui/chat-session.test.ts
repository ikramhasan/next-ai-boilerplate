// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import {
  adoption,
  ChatSession,
  continuedMessages,
  continuesMessage,
  shouldAdopt,
} from "./chat-session";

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

describe("a run that continues a message", () => {
  const asked = {
    ...message("a1", "streaming"),
    parts: [
      { type: "text", text: "Let me." },
      {
        type: "tool-sendNoteToSelf",
        toolCallId: "call-1",
        state: "approval-requested",
        input: { subject: "a", body: "b" },
        approval: { id: "approval-1" },
      },
    ],
  } as ChatUIMessage;

  it("keeps what came before, the request answered", () => {
    const messages = [message("u1"), asked];
    expect(continuesMessage(messages)).toBe(true);
    const last = continuedMessages(messages)?.at(-1);
    expect(last?.parts).toHaveLength(2);
    expect(last?.parts[1]).toMatchObject({
      state: "approval-responded",
      approval: { id: "approval-1", approved: true },
    });
  });

  it("may get the answers to its questions, so the SDK keeps it", () => {
    const question = {
      ...message("a1", "streaming"),
      parts: [
        { type: "text", text: "Two things." },
        {
          type: "tool-askUser",
          toolCallId: "call-1",
          state: "input-available",
          input: { questions: [] },
        },
      ],
    } as unknown as ChatUIMessage;
    const last = continuedMessages([message("u1"), question])?.at(-1);
    // One of the states `Chat` takes for "goes on" (ai/src/ui/chat.ts).
    expect(last?.parts[1]).toMatchObject({
      state: "input-available",
      providerExecuted: true,
    });
  });

  it("is not one that writes a new message", () => {
    expect(continuedMessages([message("u1")])).toBeNull();
    expect(
      continuedMessages([message("u1"), message("a1", "streaming", 0)]),
    ).toBeNull();
  });
});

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

  it("adopts a summary made elsewhere, never an older copy without it", () => {
    const plain = [message("u1"), message("a1", "completed")];
    const compacted = plain.map((entry) =>
      entry.id === "a1"
        ? {
            ...entry,
            metadata: { ...entry.metadata, compactedAfter: true as const },
          }
        : entry,
    );
    expect(shouldAdopt(plain, compacted)).toBe(true);
    expect(shouldAdopt(compacted, plain)).toBe(false);
  });

  it("adopts an answer that no longer asks, never one that still does", () => {
    const asking = (state: string): ChatUIMessage[] => [
      message("u1"),
      {
        ...message("a1", "awaiting-approval"),
        parts: [
          { type: "tool-sendNoteToSelf", toolCallId: "c", state },
        ] as unknown as ChatUIMessage["parts"],
      },
    ];
    const waiting = asking("approval-requested");
    expect(shouldAdopt(waiting, asking("output-denied"))).toBe(true);
    // Answered here a moment ago: the server's copy is behind.
    expect(shouldAdopt(asking("approval-responded"), waiting)).toBe(false);
    expect(shouldAdopt(waiting, waiting)).toBe(false);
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

describe("editing a sent message", () => {
  const thread = [
    message("u1"),
    message("a1", "completed"),
    message("u2"),
    message("a2", "completed"),
  ];
  const session = (partial = false) =>
    new ChatSession(
      "chat",
      {
        messages: thread,
        partial,
        runId: null,
        model: "claude-sonnet-5-5" as never,
        effort: "medium" as never,
      },
      { onTurnEnd: () => undefined },
    );
  const ids = (chat: ChatSession) => chat.chat.messages.map(({ id }) => id);

  /** The chat API: what was asked, and an answer held until `reply`. */
  function api() {
    const bodies: Record<string, unknown>[] = [];
    let reply: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: unknown, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          reply = resolve;
        });
      }),
    );
    return { bodies, reply: (response: Response) => reply(response) };
  }
  const refusal = () =>
    new Response(
      JSON.stringify({ error: { code: "rate-limited", reason: "x" } }),
      { status: 429 },
    );

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the new version and drops what came after the old one", async () => {
    const server = api();
    const chat = session();
    const sent = chat.edit("new", "u2", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(ids(chat)).toEqual(["u1", "a1", "new"]);
    expect(server.bodies[0]).toMatchObject({
      editOf: "u2",
      message: { id: "new", parts: [{ type: "text", text: "Other words" }] },
    });
    server.reply(refusal());
    await sent;
  });

  it("gives everything back when the server refuses", async () => {
    const server = api();
    const chat = session();
    const sent = chat.edit("new", "u1", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    server.reply(refusal());
    await sent;
    expect(ids(chat)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(chat.refusedEdit.get()).toEqual({
      messageId: "u1",
      text: "Other words",
    });
    expect(chat.chat.error).toBeDefined();
    // They came back: history, not questions just asked.
    expect(chat.switchedInWith(chat.chat.messages).has("u2")).toBe(true);
  });

  it("still holds the end only after an edit of its first message", async () => {
    const server = api();
    const chat = session(true);
    const sent = chat.edit("new", "u1", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    expect(ids(chat)).toEqual(["new"]);
    expect(chat.holdsAll(chat.chat.messages)).toBe(false);
    server.reply(refusal());
    await sent;
    expect(chat.holdsAll(chat.chat.messages)).toBe(false);
  });

  it("gives everything back when it is stopped on its way", async () => {
    const server = api();
    const chat = session();
    const sent = chat.edit("new", "u1", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    await chat.chat.stop();
    server.reply(refusal());
    await sent;
    expect(ids(chat)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(chat.refusedEdit.get()?.text).toBe("Other words");
  });

  it("sends a message the server never got as a new one", async () => {
    const server = api();
    const chat = session();
    const first = chat.chat.sendMessage({ id: "u3", role: "user", parts: [] });
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    server.reply(refusal());
    await first;
    const sent = chat.edit("new", "u3", "Shorter");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(2));
    expect(server.bodies[1]).toMatchObject({ message: { id: "new" } });
    expect(server.bodies[1]).not.toHaveProperty("editOf");
    server.reply(refusal());
    await sent;
    // Refused again: closing the editor leaves the message and its error.
    chat.dismissRefusedEdit();
    expect(ids(chat).at(-1)).toBe("u3");
    expect(chat.chat.error).toBeDefined();
  });

  it("keeps an unsent message unsent through another edit's refusal", async () => {
    const server = api();
    const chat = session();
    const first = chat.chat.sendMessage({ id: "u3", role: "user", parts: [] });
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    server.reply(refusal());
    await first;
    const other = chat.edit("new", "u1", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(2));
    server.reply(refusal());
    await other;
    chat.dismissRefusedEdit();
    expect(ids(chat).at(-1)).toBe("u3");
    expect(chat.chat.error).toBeDefined();
    // Sent again, it is a question asked now.
    expect(chat.switchedInWith(chat.chat.messages).has("u3")).toBe(true);
    const again = chat.chat.sendMessage({
      messageId: "u3",
      id: "u3",
      role: "user",
      parts: [],
    });
    await vi.waitFor(() => expect(server.bodies).toHaveLength(3));
    expect(chat.switchedInWith(chat.chat.messages).has("u3")).toBe(false);
    server.reply(refusal());
    await again;
    const sent = chat.edit("newer", "u3", "Shorter");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(4));
    expect(server.bodies[3]).not.toHaveProperty("editOf");
    server.reply(refusal());
    await sent;
  });

  it("forgets a refused edit once its message is gone", async () => {
    const server = api();
    const chat = session();
    const sent = chat.edit("new", "u2", "Other words");
    await vi.waitFor(() => expect(server.bodies).toHaveLength(1));
    server.reply(refusal());
    await sent;
    chat.adopt({ messages: [message("v1"), message("a9")], whole: true });
    expect(chat.refusedEdit.get()).toBeNull();
    expect(chat.chat.error).toBeUndefined();
  });

  it("never edits an answer", async () => {
    const server = api();
    const chat = session();
    await chat.edit("new", "a1", "Other words");
    expect(server.bodies).toHaveLength(0);
    expect(ids(chat)).toEqual(["u1", "a1", "u2", "a2"]);
  });
});

describe("switching versions", () => {
  it("notes what another version or the rest brings, not what a turn adds", () => {
    const shown = [message("u1"), message("a1", "completed")];
    const chat = new ChatSession(
      "chat",
      {
        messages: shown,
        runId: null,
        model: "claude-sonnet-5-5" as never,
        effort: "medium" as never,
      },
      { onTurnEnd: () => undefined },
    );
    const came = () => [...chat.switchedInWith(chat.chat.messages)];
    chat.adopt({ messages: [...shown, message("u2")], whole: true });
    expect(came()).toEqual([]);
    const above = [message("u0"), message("a0", "completed")];
    chat.adopt({
      messages: [...above, ...shown, message("u2")],
      whole: true,
    });
    expect(came()).toEqual(["u0", "a0"]);
    chat.adopt({ messages: [message("v1"), message("a9")], whole: true });
    expect(came()).toEqual(["u0", "a0", "v1", "a9"]);
  });
});

describe("a summary whose connection is lost", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lets the queued message go once no run is active, with no error", async () => {
    const posted: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        if (input.endsWith("/compact")) {
          return Response.json({ runId: "wrun_1" }, { status: 202 });
        }
        if (init?.method === "POST") {
          posted.push(String(init.body));
        }
        // The stream is gone for good, before its first chunk; not at once:
        // the message is queued by then.
        await new Promise((resolve) => setTimeout(resolve, 50));
        return new Response("gone", { status: 404 });
      }),
    );
    const session = new ChatSession(
      "c1",
      {
        messages: [message("u1"), message("a1", "completed")],
        runId: null,
        model: "claude-opus-5-6",
        effort: "medium",
      },
      { onTurnEnd: () => undefined },
    );
    const starting = session.compact("a1");
    session.afterCompactStart(() => {
      session.chat.sendMessage({ text: "And Nara?" }).catch(() => undefined);
    });
    expect(await starting).toBeNull();
    await vi.waitFor(() =>
      expect(session.chat.experimental_queuedMessages).toHaveLength(1),
    );
    await vi.waitFor(() => expect(session.endedAt).toBeGreaterThan(0));
    expect(session.endedSummary).toBe(true);
    expect(session.chat.error).toBeUndefined();
    expect(session.chat.messages).toHaveLength(2);
    expect(posted).toHaveLength(0);

    session.sendAfterLoss();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toContain("And Nara?");
  });
});

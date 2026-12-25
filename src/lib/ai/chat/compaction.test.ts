import { describe, expect, it } from "vitest";
import {
  COMPACT_NOW_MIN_TOKENS,
  COMPACTION_RETRY_GROWTH_TOKENS,
  COMPACTION_THRESHOLD_TOKENS,
} from "@/lib/ai/limits";
import {
  afterCompaction,
  canCompactAfter,
  compactionDue,
  compactionMessage,
  compactionOf,
  compactionRowId,
  compactionThreshold,
  withoutCompactionRow,
} from "./compaction";
import { toModelHistory } from "./history";
import type { ChatMessageUsage, ChatUIMessage } from "./types";
import { redactMessage } from "./usage-visibility";

function usage(contextTokens?: number): ChatMessageUsage {
  return {
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    cost: 0,
    currency: "USD",
    costNanoUsd: 0,
    modelCalls: 1,
    toolCalls: 0,
    ...(contextTokens === undefined ? {} : { contextTokens }),
  };
}

function user(id: string, text = "Hello"): ChatUIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function answer(
  id: string,
  contextTokens?: number,
  compaction?: "done" | "skipped",
): ChatUIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "text", text: "Answer", state: "done" }],
    metadata: {
      status: "completed",
      usage: usage(contextTokens),
      ...(compaction ? { compaction } : {}),
    },
  };
}

const block = {
  messageId: "u2",
  summary: "Summary of the conversation: the user is planning a trip.",
  signature: "sig-compaction",
};

describe("compactionThreshold", () => {
  it("is the app's threshold on a 1M window", () => {
    expect(compactionThreshold("claude-opus-5-6")).toBe(
      COMPACTION_THRESHOLD_TOKENS,
    );
  });
});

describe("compactionDue", () => {
  const threshold = compactionThreshold("claude-opus-5-6");

  it("compacts once the latest answer's context reaches the threshold", () => {
    expect(
      compactionDue(
        [user("u1"), answer("a1", threshold), user("u2")],
        "claude-opus-5-6",
      ),
    ).toBe(true);
  });

  it("counts the new message's text", () => {
    const history = [
      user("u1"),
      answer("a1", threshold - 10),
      user("u2", "x".repeat(60)),
    ];
    expect(compactionDue(history, "claude-opus-5-6")).toBe(true);
    expect(
      compactionDue(
        [user("u1"), answer("a1", threshold - 10), user("u2", "hi")],
        "claude-opus-5-6",
      ),
    ).toBe(false);
  });

  it("reads the latest answer that says how full the context was", () => {
    expect(
      compactionDue(
        [
          user("u1"),
          answer("a1", threshold),
          user("u2"),
          answer("a2"),
          user("u3"),
        ],
        "claude-opus-5-6",
      ),
    ).toBe(true);
    expect(
      compactionDue(
        [user("u1"), answer("a1", 1_000), user("u2")],
        "claude-opus-5-6",
      ),
    ).toBe(false);
  });

  it("after a summary that failed, waits until the context has grown", () => {
    const failedAt = threshold + 1_000;
    const history = (latest: number) => [
      user("u1"),
      answer("a1", failedAt, "skipped"),
      user("u2"),
      answer("a2", latest),
      user("u3"),
    ];
    expect(compactionDue(history(failedAt + 5_000), "claude-opus-5-6")).toBe(
      false,
    );
    expect(
      compactionDue(
        history(failedAt + COMPACTION_RETRY_GROWTH_TOKENS),
        "claude-opus-5-6",
      ),
    ).toBe(true);
  });

  it("never fires without a measured answer or a user message last", () => {
    expect(
      compactionDue([user("u1"), answer("a1"), user("u2")], "claude-opus-5-6"),
    ).toBe(false);
    expect(
      compactionDue([user("u1"), answer("a1", threshold)], "claude-opus-5-6"),
    ).toBe(false);
  });
});

describe("afterCompaction", () => {
  const history = [user("u1"), answer("a1"), user("u2"), answer("a2")];

  it("starts at the summary's user message", () => {
    expect(afterCompaction(history, block).map(({ id }) => id)).toEqual([
      "u2",
      "a2",
    ]);
  });

  it("keeps the whole branch without a summary on it", () => {
    expect(afterCompaction(history, null)).toHaveLength(4);
    expect(
      afterCompaction(history, { messageId: "elsewhere" }).map(({ id }) => id),
    ).toEqual(["u1", "a1", "u2", "a2"]);
  });
});

describe("a summary asked for at an answer", () => {
  const atAnswer = { ...block, messageId: "a1" };

  it("covers that answer too", () => {
    const history = [user("u1"), answer("a1"), user("u2"), answer("a2")];
    expect(afterCompaction(history, atAnswer).map(({ id }) => id)).toEqual([
      "u2",
      "a2",
    ]);
    expect(afterCompaction(history.slice(0, 2), atAnswer)).toEqual([]);
  });

  it("is sent first, then the next question", async () => {
    const history = [user("u1"), answer("a1"), user("u2", "And Nara?")];
    expect(await toModelHistory(history, { compaction: atAnswer })).toEqual([
      compactionMessage(atAnswer),
      { role: "user", content: [{ type: "text", text: "And Nara?" }] },
    ]);
  });
});

describe("canCompactAfter", () => {
  const long = (metadata: ChatUIMessage["metadata"] = {}): ChatUIMessage => {
    const message = answer("a1", COMPACT_NOW_MIN_TOKENS);
    return {
      ...message,
      metadata: {
        ...message.metadata,
        requestedModel: "claude-opus-5-6",
        ...metadata,
      },
    };
  };

  it("needs a finished answer", () => {
    expect(canCompactAfter(long())).toBe(true);
    expect(canCompactAfter(long({ status: "stopped" }))).toBe(true);
    for (const status of [
      "streaming",
      "failed",
      "refused",
      "awaiting-approval",
      "awaiting-input",
    ] as const) {
      expect(canCompactAfter(long({ status }))).toBe(false);
    }
    expect(canCompactAfter(user("u1"))).toBe(false);
    expect(canCompactAfter(undefined)).toBe(false);
  });

  it("is not offered for a short chat or one just compacted", () => {
    expect(canCompactAfter(long({ usage: usage(1000) }))).toBe(false);
    expect(canCompactAfter(long({ usage: usage() }))).toBe(false);
    expect(canCompactAfter(long({ compactedAfter: true }))).toBe(false);
  });

  it("says the same to the browser, which has a percentage only", () => {
    for (const tokens of [24_000, 24_999, 25_000, 29_000, 31_000, 90_000]) {
      const stored = long({ usage: usage(tokens) });
      const seen = redactMessage(stored, { showUsage: false });
      expect(canCompactAfter(seen)).toBe(canCompactAfter(stored));
    }
  });
});

describe("withoutCompactionRow", () => {
  const row: ChatUIMessage = {
    id: compactionRowId("wrun_1"),
    role: "assistant",
    parts: [],
  };

  it("marks the answer once the summary is done", () => {
    const shown = withoutCompactionRow(
      [user("u1"), answer("a1", 90_000), row],
      {
        compaction: "done",
        summaryOf: "a1",
        usage: usage(6000),
      },
    );
    expect(shown.map(({ id }) => id)).toEqual(["u1", "a1"]);
    expect(shown[1]?.metadata).toMatchObject({
      status: "completed",
      compactedAfter: true,
      usage: { contextTokens: 6000 },
    });
  });

  it("marks no other answer once the user switched versions", () => {
    const shown = withoutCompactionRow(
      [user("u1b"), answer("a1b", 90_000), row],
      { compaction: "done", summaryOf: "a1", usage: usage(6000) },
    );
    expect(shown).toEqual([user("u1b"), answer("a1b", 90_000)]);
  });

  it("leaves the answer unmarked without one", () => {
    const shown = withoutCompactionRow(
      [user("u1"), answer("a1", 90_000), row],
      {
        compaction: "skipped",
        summaryOf: "a1",
        status: "stopped",
      },
    );
    expect(shown[1]).toEqual(answer("a1", 90_000));
  });
});

describe("compactionOf", () => {
  it("finds the signed block among the call's parts", () => {
    expect(
      compactionOf([
        {
          type: "text",
          text: block.summary,
          providerMetadata: {
            anthropic: { type: "compaction", signature: block.signature },
          },
        },
      ]),
    ).toEqual({ summary: block.summary, signature: block.signature });
  });

  it("is null for an ordinary reply, an unsigned or an empty block", () => {
    expect(compactionOf([{ type: "text", text: "Sure!" }])).toBeNull();
    expect(
      compactionOf([
        {
          type: "text",
          text: block.summary,
          providerMetadata: { anthropic: { type: "compaction" } },
        },
      ]),
    ).toBeNull();
    expect(
      compactionOf([
        {
          type: "text",
          text: "",
          providerMetadata: {
            anthropic: { type: "compaction", signature: "sig" },
          },
        },
      ]),
    ).toBeNull();
  });
});

describe("toModelHistory with a summary", () => {
  it("sends the block first, then the branch from its user message", async () => {
    const model = await toModelHistory(
      [user("u1", "First"), answer("a1"), user("u2", "Second"), answer("a2")],
      { compaction: block },
    );
    expect(model[0]).toEqual(compactionMessage(block));
    expect(model[0]).toEqual({
      role: "assistant",
      content: [
        {
          type: "text",
          text: block.summary,
          providerOptions: {
            anthropic: { type: "compaction", signature: block.signature },
          },
        },
      ],
    });
    expect(model.slice(1).map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(JSON.stringify(model)).not.toContain("First");
  });

  it("is the plain history when the summary is not on the branch", async () => {
    const history = [user("u1"), answer("a1")];
    expect(
      await toModelHistory(history, {
        compaction: { ...block, messageId: "other" },
      }),
    ).toEqual(await toModelHistory(history));
  });
});

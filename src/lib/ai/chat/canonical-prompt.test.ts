import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  canonicalPrompt,
  compareJsonbKeys,
} from "./canonical-prompt";
import type { ModelCallOptions } from "./model-types";

type Prompt = ModelCallOptions["prompt"];

describe("compareJsonbKeys", () => {
  it("orders shorter keys first, then by UTF-8 bytes", () => {
    const keys = ["snippet", "title", "url", "site", "date", "ä", "b", "aa"];
    expect([...keys].sort(compareJsonbKeys)).toEqual([
      "b",
      "aa",
      // "ä" is two bytes in UTF-8, so it sorts with the two-letter keys.
      "ä",
      "url",
      "date",
      "site",
      "title",
      "snippet",
    ]);
  });
});

describe("canonicalJson", () => {
  it("gives objects with the same entries the same bytes, at any depth", () => {
    const built = {
      query: "q",
      results: [{ title: "T", url: "https://a.example/", site: "a", n: 1 }],
    };
    const stored = {
      results: [{ n: 1, url: "https://a.example/", site: "a", title: "T" }],
      query: "q",
    };
    expect(JSON.stringify(canonicalJson(built))).toBe(
      JSON.stringify(canonicalJson(stored)),
    );
    expect(JSON.stringify(canonicalJson(built))).toBe(
      '{"query":"q","results":[{"n":1,"url":"https://a.example/","site":"a","title":"T"}]}',
    );
  });

  it("keeps array order, values and anything that is not a plain object", () => {
    const bytes = new Uint8Array([1, 2]);
    expect(canonicalJson([3, 1, 2])).toEqual([3, 1, 2]);
    expect(canonicalJson("text")).toBe("text");
    expect(canonicalJson(null)).toBeNull();
    expect(canonicalJson({ data: bytes }).data).toBe(bytes);
  });
});

function prompt(output: unknown, input: unknown): Prompt {
  return [
    { role: "user", content: [{ type: "text", text: "Find it" }] },
    {
      role: "assistant",
      content: [
        { type: "reasoning", text: "Let me search." },
        {
          type: "tool-call",
          toolCallId: "call-1",
          toolName: "searchWeb",
          input,
        },
      ],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-1",
          toolName: "searchWeb",
          output: { type: "json", value: output as never },
        },
      ],
    },
  ] as Prompt;
}

describe("canonicalPrompt", () => {
  it("sends a tool call and result the same, whatever order storage left them in", () => {
    // As the tool built it during the turn, and as jsonb returns it later.
    const duringTheTurn = prompt(
      { query: "q", results: [{ title: "T", url: "u", site: "s" }] },
      { query: "q", type: "news" },
    );
    const fromTheDatabase = prompt(
      { query: "q", results: [{ url: "u", site: "s", title: "T" }] },
      { type: "news", query: "q" },
    );
    expect(JSON.stringify(canonicalPrompt(duringTheTurn))).toBe(
      JSON.stringify(canonicalPrompt(fromTheDatabase)),
    );
  });

  it("leaves text, reasoning and system messages as they are", () => {
    const system: Prompt = [{ role: "system", content: "Be brief." }];
    expect(canonicalPrompt(system)).toEqual(system);
    const original = prompt({ b: 1, a: 2 }, { q: "x" });
    const canonical = canonicalPrompt(original);
    expect(canonical[0]).toEqual(original[0]);
    expect(canonical[1]).toEqual(canonicalPrompt(original)[1]);
    expect(canonical[1]?.content[0]).toEqual({
      type: "reasoning",
      text: "Let me search.",
    });
  });
});

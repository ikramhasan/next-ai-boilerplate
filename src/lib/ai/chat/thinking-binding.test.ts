import { describe, expect, it } from "vitest";
import type { ModelCallOptions, ModelStreamPart } from "./model-types";
import {
  promptFingerprint,
  tagThinking,
  withoutStaleThinking,
} from "./thinking-binding";

type Prompt = ModelCallOptions["prompt"];
type Tools = NonNullable<ModelCallOptions["tools"]>;

const SEARCH = {
  type: "function",
  name: "searchWeb",
  description: "Search the web.",
  inputSchema: { type: "object", properties: { query: { type: "string" } } },
} as Tools[number];
const TIME = {
  type: "function",
  name: "getCurrentTime",
  description: "The time.",
  inputSchema: { type: "object", properties: {} },
} as Tools[number];

const system = (text: string): Prompt => [{ role: "system", content: text }];

describe("promptFingerprint", () => {
  it("ignores tool order, key order and cache markers", async () => {
    const a = await promptFingerprint({
      prompt: system("Be brief."),
      tools: [SEARCH, TIME],
    });
    const b = await promptFingerprint({
      prompt: system("Be brief."),
      tools: [
        {
          ...TIME,
          providerOptions: {
            anthropic: { cacheControl: { type: "ephemeral" } },
          },
        } as Tools[number],
        {
          inputSchema: SEARCH.type === "function" ? SEARCH.inputSchema : {},
          description: "Search the web.",
          name: "searchWeb",
          type: "function",
        } as Tools[number],
      ],
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
  });

  it("changes with the system prompt or any tool definition", async () => {
    const base = await promptFingerprint({
      prompt: system("Be brief."),
      tools: [SEARCH],
    });
    const otherSystem = await promptFingerprint({
      prompt: system("Be thorough."),
      tools: [SEARCH],
    });
    const otherTool = await promptFingerprint({
      prompt: system("Be brief."),
      tools: [{ ...SEARCH, description: "Search." } as Tools[number]],
    });
    const moreTools = await promptFingerprint({
      prompt: system("Be brief."),
      tools: [SEARCH, TIME],
    });
    expect(new Set([base, otherSystem, otherTool, moreTools]).size).toBe(4);
  });

  it("reads only the leading system messages", async () => {
    const leading = await promptFingerprint({ prompt: system("A"), tools: [] });
    const withHistory = await promptFingerprint({
      prompt: [
        ...system("A"),
        { role: "user", content: [{ type: "text", text: "Hi" }] },
        { role: "system", content: "Mid-conversation note" },
      ],
      tools: [],
    });
    expect(withHistory).toBe(leading);
  });
});

describe("tagThinking", () => {
  it("tags thinking parts that carry metadata, keeping the signature", () => {
    const signed = {
      type: "reasoning-delta",
      id: "r1",
      delta: "",
      providerMetadata: { anthropic: { signature: "sig" } },
    } as ModelStreamPart;
    expect(tagThinking(signed, "fp")).toEqual({
      ...signed,
      providerMetadata: {
        anthropic: { signature: "sig" },
        app: { promptFingerprint: "fp" },
      },
    });
  });

  it("never adds metadata where there was none, or to other parts", () => {
    const bare = { type: "reasoning-end", id: "r1" } as ModelStreamPart;
    expect(tagThinking(bare, "fp")).toBe(bare);
    const text = {
      type: "text-delta",
      id: "t1",
      delta: "Hi",
      providerMetadata: { anthropic: {} },
    } as ModelStreamPart;
    expect(tagThinking(text, "fp")).toBe(text);
  });
});

function thinking(text: string, fingerprint?: string) {
  return {
    type: "reasoning",
    text,
    providerOptions: {
      anthropic: { signature: `sig-${text}` },
      ...(fingerprint ? { app: { promptFingerprint: fingerprint } } : {}),
    },
  };
}

function conversation(...assistantContent: unknown[][]): Prompt {
  const prompt: unknown[] = [{ role: "system", content: "Be brief." }];
  for (const [index, content] of assistantContent.entries()) {
    prompt.push({
      role: "user",
      content: [{ type: "text", text: `Question ${index}` }],
    });
    prompt.push({ role: "assistant", content });
  }
  return prompt as Prompt;
}

function thinkingTexts(prompt: Prompt): string[] {
  return prompt.flatMap((message) =>
    message.role === "assistant"
      ? message.content
          .filter((part) => part.type === "reasoning")
          .map((part) => (part as { text: string }).text)
      : [],
  );
}

describe("withoutStaleThinking", () => {
  const answer = { type: "text", text: "Answer" };

  it("sends everything when all thinking was made under this prompt", () => {
    const prompt = conversation(
      [thinking("a", "now"), answer],
      [thinking("b", "now"), answer],
    );
    expect(withoutStaleThinking(prompt, "now")).toEqual({ prompt, dropped: 0 });
  });

  it("leaves out the thinking up to the last stale block, nothing else", () => {
    const prompt = conversation(
      [thinking("old-1", "before"), answer],
      [thinking("untagged"), { type: "text", text: "Second" }],
      [thinking("new-1", "now"), thinking("new-2", "now"), answer],
    );
    const result = withoutStaleThinking(prompt, "now");
    expect(result.dropped).toBe(2);
    expect(thinkingTexts(result.prompt)).toEqual(["new-1", "new-2"]);
    // Every user message, text and tool part is still there, untouched.
    const withoutThinking = (p: Prompt) =>
      JSON.stringify(
        p.map((message) =>
          message.role === "assistant"
            ? message.content.filter((part) => part.type !== "reasoning")
            : message,
        ),
      );
    expect(withoutThinking(result.prompt)).toBe(withoutThinking(prompt));
  });

  it("removes a leading run even when fresh blocks sit inside it", () => {
    // A rollback: made under "now", then "other", then "now" again.
    const prompt = conversation(
      [thinking("first", "now"), answer],
      [thinking("middle", "other"), answer],
      [thinking("last", "now"), answer],
    );
    const result = withoutStaleThinking(prompt, "now");
    expect(result.dropped).toBe(2);
    expect(thinkingTexts(result.prompt)).toEqual(["last"]);
  });

  it("drops an assistant message that was only stale thinking", () => {
    const prompt = conversation([thinking("only", "before")], [answer]);
    const result = withoutStaleThinking(prompt, "now");
    expect(result.dropped).toBe(1);
    expect(result.prompt.filter((m) => m.role === "assistant")).toHaveLength(1);
  });
});

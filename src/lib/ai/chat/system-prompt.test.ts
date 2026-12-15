import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  FEATURE_PROMPTS,
  SYSTEM_PROMPT,
  systemInstructions,
  systemPrompt,
} from "./system-prompt";

/*
 * The system prompt is the cached prefix of every request: with every
 * optional feature off it must stay byte for byte the base prompt, and each
 * feature adds only its own paragraph.
 */

const NONE = { connections: false } as const;

describe("system prompt", () => {
  it("is the base prompt with every feature off", () => {
    expect(SYSTEM_PROMPT).toHaveLength(1716);
    expect(createHash("sha256").update(SYSTEM_PROMPT).digest("hex")).toBe(
      "fa72caa8b95d23c0aa493c1df6565d06771e5691ef4be2bd280f533cf4fbb9ae",
    );
    expect(systemPrompt(NONE)).toBe(SYSTEM_PROMPT);
    expect(systemInstructions(NONE).content).toBe(SYSTEM_PROMPT);
  });

  it("adds one paragraph about connections when they are on", () => {
    const prompt = systemPrompt({ connections: true });
    expect(prompt).toBe(`${SYSTEM_PROMPT}\n\n${FEATURE_PROMPTS.connections}`);
    const added = FEATURE_PROMPTS.connections;
    expect(added).not.toContain("\n");
    expect(added).toContain("COMPOSIO_SEARCH_TOOLS first");
    expect(added).toContain("COMPOSIO_MANAGE_CONNECTIONS");
    expect(added).toContain("Never write connection links");
    expect(added).toContain("Never invent tool slugs or arguments");
  });

  it("is the same for the same features on every call", () => {
    expect(systemInstructions({ connections: true })).toEqual(
      systemInstructions({ connections: true }),
    );
  });

  it("keeps the cache breakpoint in every variant", () => {
    for (const connections of [false, true]) {
      expect(systemInstructions({ connections }).providerOptions).toEqual({
        anthropic: { cacheControl: { type: "ephemeral" } },
      });
    }
  });
});

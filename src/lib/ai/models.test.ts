import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ID,
  isModelId,
  MODEL_IDS,
  MODEL_LIST,
  MODELS,
  parseModelSelection,
  TITLE_MODEL_ID,
} from "./models.ts";

describe("model registry", () => {
  it("lists every model once, keyed by its own id", () => {
    expect(MODEL_LIST.map((model) => model.id)).toEqual([...MODEL_IDS]);
    for (const id of MODEL_IDS) {
      expect(MODELS[id].id).toBe(id);
      expect(MODELS[id].efforts).toContain(MODELS[id].defaultEffort);
    }
  });

  it("defaults to Opus 5.5 and titles with Haiku 5.5", () => {
    expect(DEFAULT_MODEL_ID).toBe("claude-opus-5-5");
    expect(TITLE_MODEL_ID).toBe("claude-haiku-5-5");
  });

  it("narrows model ids", () => {
    expect(isModelId("claude-sonnet-5-5")).toBe(true);
    expect(isModelId("claude-sonnet-4-5")).toBe(false);
    expect(isModelId(42)).toBe(false);
  });
});

describe("parseModelSelection", () => {
  it("accepts a known model and effort", () => {
    expect(parseModelSelection("claude-fable-5-2", "max")).toEqual({
      ok: true,
      modelId: "claude-fable-5-2",
      effort: "max",
    });
  });

  it("fills in the default model and the model's default effort", () => {
    expect(parseModelSelection(undefined)).toEqual({
      ok: true,
      modelId: "claude-opus-5-5",
      effort: "medium",
    });
    expect(parseModelSelection("claude-sonnet-5-5", "")).toEqual({
      ok: true,
      modelId: "claude-sonnet-5-5",
      effort: "high",
    });
  });

  it("rejects unknown models and efforts instead of substituting", () => {
    expect(parseModelSelection("gpt-9")).toEqual({
      ok: false,
      error: "Unknown model.",
    });
    expect(parseModelSelection({ id: "claude-opus-5-5" })).toMatchObject({
      ok: false,
    });
    expect(parseModelSelection("claude-opus-5-5", "extreme")).toEqual({
      ok: false,
      error: "Unsupported effort for this model.",
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  currentModelId,
  DEFAULT_MODEL_ID,
  isModelId,
  MODEL_IDS,
  MODEL_LIST,
  MODELS,
  modelDisplayName,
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

  it("defaults to Opus 5.6 and titles with Haiku 5.5", () => {
    expect(DEFAULT_MODEL_ID).toBe("claude-opus-5-6");
    expect(TITLE_MODEL_ID).toBe("claude-haiku-5-5");
  });

  it("moves retired models to their successor and keeps their names", () => {
    expect(isModelId("claude-opus-5-5")).toBe(false);
    expect(currentModelId("claude-opus-5-5")).toBe("claude-opus-5-6");
    expect(currentModelId("claude-sonnet-5-5")).toBe("claude-sonnet-5-6");
    expect(currentModelId("toString")).toBeUndefined();
    expect(modelDisplayName("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(modelDisplayName("gpt-9")).toBeUndefined();
    expect(parseModelSelection("claude-sonnet-5-5", "max")).toEqual({
      ok: true,
      modelId: "claude-sonnet-5-6",
      effort: "max",
    });
  });

  it("narrows model ids", () => {
    expect(isModelId("claude-sonnet-5-6")).toBe(true);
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
      modelId: "claude-opus-5-6",
      effort: "medium",
    });
    expect(parseModelSelection("claude-sonnet-5-6", "")).toEqual({
      ok: true,
      modelId: "claude-sonnet-5-6",
      effort: "medium",
    });
  });

  it("rejects unknown models and efforts instead of substituting", () => {
    expect(parseModelSelection("gpt-9")).toEqual({
      ok: false,
      error: "unknownModel",
    });
    expect(parseModelSelection({ id: "claude-opus-5-6" })).toMatchObject({
      ok: false,
    });
    expect(parseModelSelection("claude-opus-5-6", "extreme")).toEqual({
      ok: false,
      error: "unsupportedEffort",
    });
  });
});

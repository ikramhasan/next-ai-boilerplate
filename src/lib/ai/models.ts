/*
 * The models this app offers, and nothing else. Safe to import from client
 * components (the model selector reads it): no secrets, no server-only code.
 *
 * Prices are not here on purpose. They come from models.dev through
 * `src/lib/ai/pricing/`, so a price change never needs a deploy.
 *
 * Facts below were checked against Anthropic's docs on 2026-12-22: all four
 * models take images and PDFs, have a 1M-token context window and 128K
 * output, run adaptive thinking (which cannot be switched off on any of
 * them in this app), and accept every effort level from `low` to `max`.
 */

export const MODEL_IDS = [
  "claude-opus-5-6",
  "claude-fable-5-2",
  "claude-sonnet-5-6",
  "claude-haiku-5-5",
] as const;

export type ModelId = (typeof MODEL_IDS)[number];

/** `output_config.effort` values, cheapest first. */
const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

export type Effort = (typeof EFFORT_LEVELS)[number];

export type ModelFamily = "opus" | "fable" | "sonnet" | "haiku";

export interface ChatModel {
  id: ModelId;
  /** Display name, e.g. "Claude Opus 5.6". */
  name: string;
  family: ModelFamily;
  /** Effort levels the model accepts, cheapest first. */
  efforts: readonly Effort[];
  /** The effort the app sends when the user has not picked one. */
  defaultEffort: Effort;
  /** What the API uses when no effort is sent (for reference only). */
  apiDefaultEffort: Effort;
  supportsImages: boolean;
  supportsPdfs: boolean;
  /** Adaptive thinking. On these models it is always on. */
  supportsThinking: boolean;
  /** `speed: "fast"` on the Claude API, at premium prices. */
  supportsFastMode: boolean;
  /** Input context window, in tokens. */
  contextWindow: number;
  /** Maximum `max_tokens`, in tokens. */
  maxOutputTokens: number;
}

const ONE_MILLION = 1_000_000;
const MAX_OUTPUT = 128_000;

export const MODELS: Readonly<Record<ModelId, ChatModel>> = {
  "claude-opus-5-6": {
    id: "claude-opus-5-6",
    name: "Claude Opus 5.6",
    family: "opus",
    efforts: EFFORT_LEVELS,
    defaultEffort: "medium",
    apiDefaultEffort: "medium",
    supportsImages: true,
    supportsPdfs: true,
    supportsThinking: true,
    supportsFastMode: false,
    contextWindow: ONE_MILLION,
    maxOutputTokens: MAX_OUTPUT,
  },
  "claude-fable-5-2": {
    id: "claude-fable-5-2",
    name: "Claude Fable 5.2",
    family: "fable",
    efforts: EFFORT_LEVELS,
    defaultEffort: "high",
    apiDefaultEffort: "high",
    supportsImages: true,
    supportsPdfs: true,
    supportsThinking: true,
    supportsFastMode: true,
    contextWindow: ONE_MILLION,
    maxOutputTokens: MAX_OUTPUT,
  },
  "claude-sonnet-5-6": {
    id: "claude-sonnet-5-6",
    name: "Claude Sonnet 5.6",
    family: "sonnet",
    efforts: EFFORT_LEVELS,
    defaultEffort: "medium",
    apiDefaultEffort: "medium",
    supportsImages: true,
    supportsPdfs: true,
    supportsThinking: true,
    supportsFastMode: false,
    contextWindow: ONE_MILLION,
    maxOutputTokens: MAX_OUTPUT,
  },
  "claude-haiku-5-5": {
    id: "claude-haiku-5-5",
    name: "Claude Haiku 5.5",
    family: "haiku",
    efforts: EFFORT_LEVELS,
    defaultEffort: "medium",
    apiDefaultEffort: "medium",
    supportsImages: true,
    supportsPdfs: true,
    supportsThinking: true,
    supportsFastMode: false,
    contextWindow: ONE_MILLION,
    maxOutputTokens: MAX_OUTPUT,
  },
};

/** The models in display order. */
export const MODEL_LIST: readonly ChatModel[] = MODEL_IDS.map(
  (id) => MODELS[id],
);

/** Used for new conversations. */
export const DEFAULT_MODEL_ID: ModelId = "claude-opus-5-6";

/** Cheap model that writes conversation titles. */
export const TITLE_MODEL_ID: ModelId = "claude-haiku-5-5";

export function isModelId(value: unknown): value is ModelId {
  return (
    typeof value === "string" &&
    (MODEL_IDS as readonly string[]).includes(value)
  );
}

/**
 * Models the app used to offer. Chats, answers and the model cookie still
 * name them: a chat goes on with the successor, and what a retired model
 * already answered (or answers now, as a refusal fallback) keeps its name.
 */
const RETIRED_MODELS: Readonly<
  Record<string, { name: string; successor: ModelId }>
> = {
  "claude-opus-5-5": { name: "Claude Opus 5.5", successor: "claude-opus-5-6" },
  "claude-sonnet-5-5": {
    name: "Claude Sonnet 5.5",
    successor: "claude-sonnet-5-6",
  },
};

function retiredModel(id: unknown) {
  return typeof id === "string" && Object.hasOwn(RETIRED_MODELS, id)
    ? RETIRED_MODELS[id]
    : undefined;
}

/** The offered model for an id: itself, a retired one's successor, or none. */
export function currentModelId(id: unknown): ModelId | undefined {
  return isModelId(id) ? id : retiredModel(id)?.successor;
}

/** The offered model for a stored id; the default when it names none. */
export function storedModelId(id: unknown): ModelId {
  return currentModelId(id) ?? DEFAULT_MODEL_ID;
}

/** Display name of an offered or retired model; undefined for any other id. */
export function modelDisplayName(id: string): string | undefined {
  return isModelId(id) ? MODELS[id].name : retiredModel(id)?.name;
}

export function isEffort(value: unknown): value is Effort {
  return (
    typeof value === "string" &&
    (EFFORT_LEVELS as readonly string[]).includes(value)
  );
}

export type ModelSelection =
  | { ok: true; modelId: ModelId; effort: Effort }
  /** `error` names the refusal sentence (`chat.refusals.<error>`). */
  | { ok: false; error: "unknownModel" | "unsupportedEffort" };

/**
 * Narrow an untrusted model id and effort (e.g. from a request body) to a
 * model this app offers and an effort that model accepts. A missing model
 * means the default model; a missing effort means the model's default
 * effort; a retired model means its successor. Anything else that is not
 * recognised is an error, never silently
 * replaced, so a typo cannot quietly run a more expensive model.
 */
export function parseModelSelection(
  model: unknown,
  effort?: unknown,
): ModelSelection {
  const modelId =
    model == null || model === "" ? DEFAULT_MODEL_ID : currentModelId(model);
  if (!modelId) {
    return { ok: false, error: "unknownModel" };
  }
  const config = MODELS[modelId];
  if (effort == null || effort === "") {
    return { ok: true, modelId, effort: config.defaultEffort };
  }
  if (!(isEffort(effort) && config.efforts.includes(effort))) {
    return { ok: false, error: "unsupportedEffort" };
  }
  return { ok: true, modelId, effort };
}

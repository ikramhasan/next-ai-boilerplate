import {
  DEFAULT_MODEL_ID,
  type Effort,
  isEffort,
  isModelId,
  MODELS,
  type ModelId,
} from "@/lib/ai/models";

/*
 * Small per-browser preferences in cookies, so the server renders the right
 * thing on the first paint (no flash of the default model or of UTC day
 * groups): the model and effort last picked (the default for a new chat)
 * and the browser's time zone (for "Today" / "Yesterday" in the list).
 * Not secret and not authority: the server validates the model again.
 */

export const MODEL_COOKIE = "chat_model";
export const TIME_ZONE_COOKIE = "tz";

const YEAR = 60 * 60 * 24 * 365;

export interface ModelChoice {
  model: ModelId;
  effort: Effort;
}

function defaultModelChoice(): ModelChoice {
  return {
    model: DEFAULT_MODEL_ID,
    effort: MODELS[DEFAULT_MODEL_ID].defaultEffort,
  };
}

/** `claude-opus-5-5:high` → a choice the app offers, or the default. */
export function parseModelChoice(value: string | undefined): ModelChoice {
  const [model, effort] = (value ?? "").split(":");
  if (!isModelId(model)) {
    return defaultModelChoice();
  }
  const config = MODELS[model];
  return {
    model,
    effort:
      isEffort(effort) && config.efforts.includes(effort)
        ? effort
        : config.defaultEffort,
  };
}

/** Best effort: a browser without the Cookie Store API keeps the defaults. */
function writeCookie(name: string, value: string) {
  if (typeof cookieStore === "undefined") {
    return;
  }
  cookieStore
    .set({
      name,
      value: encodeURIComponent(value),
      path: "/",
      expires: Date.now() + YEAR * 1000,
      sameSite: "lax",
    })
    .catch(() => undefined);
}

export function rememberModelChoice(choice: ModelChoice) {
  writeCookie(MODEL_COOKIE, `${choice.model}:${choice.effort}`);
}

export function rememberTimeZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone) {
    writeCookie(TIME_ZONE_COOKIE, zone);
  }
}

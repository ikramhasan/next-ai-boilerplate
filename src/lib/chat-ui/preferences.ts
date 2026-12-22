import {
  currentModelId,
  DEFAULT_MODEL_ID,
  type Effort,
  isEffort,
  MODELS,
  type ModelId,
} from "@/lib/ai/models";

/*
 * Small per-browser preferences in cookies: the model and effort last
 * picked (the default for a new chat, read in the browser) and the
 * browser's time zone (for dates the server writes: usage, exports, the
 * model's sense of "today"). Not secret and not authority: the server
 * validates the model again.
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

/** `claude-opus-5-6:high` → a choice the app offers, or the default. */
function parseModelChoice(value: string | undefined): ModelChoice {
  const [id, effort] = (value ?? "").split(":");
  const model = currentModelId(id);
  if (!model) {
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

/** The model cookie's raw (encoded) value → a choice (server and client). */
export function modelChoiceFromCookie(raw: string | undefined): ModelChoice {
  let value = "";
  try {
    value = decodeURIComponent(raw ?? "");
  } catch {
    // A malformed cookie: the default.
  }
  return parseModelChoice(value);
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

let lastCookie: { raw: string; choice: ModelChoice } | null = null;

/**
 * The model choice in this browser's cookie (client only), the same object
 * until the cookie changes (for `useSyncExternalStore`).
 */
export function readModelChoiceCookie(): ModelChoice {
  const prefix = `${MODEL_COOKIE}=`;
  const raw =
    document.cookie
      .split("; ")
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length) ?? "";
  if (lastCookie?.raw !== raw) {
    lastCookie = { raw, choice: modelChoiceFromCookie(raw) };
  }
  return lastCookie.choice;
}

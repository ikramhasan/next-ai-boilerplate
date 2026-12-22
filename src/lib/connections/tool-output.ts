import { MAX_CONNECTION_TOOL_OUTPUT_CHARS } from "./limits";

/*
 * Pure helpers for connection tool results and names. Client-safe.
 */

export const TRUNCATION_NOTE =
  "This result was too large and was cut off. Only the beginning is shown in partialJson, which is incomplete JSON. Do not guess the rest: repeat the request narrowed down (a smaller page size or limit, a more specific query, fewer fields, or one item at a time).";

/**
 * `data` as Postgres `jsonb` takes it: no NUL characters, no half surrogate
 * pairs (a command can print any bytes). A refused write would lose the
 * result of something that already ran.
 */
function storable(data: unknown): unknown {
  if (typeof data === "string") {
    return data.replaceAll("\u0000", "").toWellFormed();
  }
  if (Array.isArray(data)) {
    return data.map(storable);
  }
  if (typeof data === "object" && data !== null) {
    return Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        storable(key) as string,
        storable(value),
      ]),
    );
  }
  return data;
}

/**
 * The result as the model receives it: unchanged (but `storable`) when its JSON fits in
 * `maxChars`, else an object with the start of the JSON and a note saying
 * it was cut and how to ask for less. The returned value's JSON never
 * exceeds `maxChars`.
 */
export function capToolOutput(
  data: unknown,
  maxChars: number = MAX_CONNECTION_TOOL_OUTPUT_CHARS,
): unknown {
  const clean = storable(data);
  const json = JSON.stringify(clean) ?? "null";
  if (json.length <= maxChars) {
    return clean;
  }
  const envelope = (partialJson: string) => ({
    truncated: true,
    note: TRUNCATION_NOTE,
    originalChars: json.length,
    partialJson,
  });
  let keep = Math.max(0, maxChars - JSON.stringify(envelope("")).length);
  // Escaping (quotes, backslashes, control characters) grows the cut JSON
  // when it is embedded as a string; shrink until it fits.
  for (;;) {
    const partial = cutAt(json, keep);
    const capped = envelope(partial);
    const overflow = JSON.stringify(capped).length - maxChars;
    if (overflow <= 0 || keep === 0) {
      return capped;
    }
    keep = Math.max(0, keep - Math.max(overflow, 1));
  }
}

/** `text` cut to `length` code units, never inside a surrogate pair. */
function cutAt(text: string, length: number): string {
  const cut = text.slice(0, length);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

const ACRONYMS = new Set([
  "API",
  "CSV",
  "HTML",
  "ID",
  "IDS",
  "JSON",
  "PDF",
  "PR",
  "SMS",
  "SQL",
  "URL",
  "URLS",
]);

/**
 * A readable name for a tool slug, for tools Composio could not describe:
 * `GMAIL_SEND_EMAIL` → "Send email". The toolkit prefix is dropped: the
 * toolkit's slug or name when given and it matches (`GOOGLEDOCS_...` with
 * "Google Docs"), else the first word.
 */
export function humanizeToolSlug(slug: string, toolkitName?: string): string {
  const words = slug.split(/[_\s]+/).filter(Boolean);
  if (words.length === 0) {
    return slug;
  }
  const prefix = prefixLength(words, toolkitName);
  const rest = words.length > prefix ? words.slice(prefix) : words;
  return rest
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (ACRONYMS.has(upper)) {
        return upper === "IDS" ? "IDs" : upper.replace(/^URLS$/, "URLs");
      }
      const lower = word.toLowerCase();
      return index === 0
        ? lower.charAt(0).toUpperCase() + lower.slice(1)
        : lower;
    })
    .join(" ");
}

/** How many leading words of the slug spell the toolkit. */
function prefixLength(words: string[], toolkitName?: string): number {
  const toolkit = (toolkitName ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  if (toolkit) {
    let joined = "";
    for (let index = 0; index < words.length - 1; index++) {
      joined += (words[index] ?? "").toUpperCase();
      if (joined === toolkit) {
        return index + 1;
      }
      if (!toolkit.startsWith(joined)) {
        break;
      }
    }
  }
  return 1;
}

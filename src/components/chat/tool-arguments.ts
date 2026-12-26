/*
 * A tool call's arguments in words, for an approval card: short
 * label/value lines instead of JSON. Keys are humanised ("markdown_text" ->
 * "Markdown text"), long values are cut, nested values are summarised
 * ("3 items", "4 fields") and values under secret-looking keys are masked.
 * Pure and client-safe; the values come from the model, so they are only
 * ever rendered as text.
 *
 * That is the short form, for a row that says what was done. A request that
 * waits for the user's answer shows `everyArgument` instead: all of it, since
 * what is left out of a request is what someone would hide there.
 *
 * Keys are the provider's argument names: their humanised form is data and
 * stays as it is. The words around the values (Yes, None, "3 items") and
 * the numbers are in the viewer's language (`chat.tools.arguments`).
 */

import { markInvisible } from "@/lib/mcp/text";
import { listFormat, numberFormat } from "./intl-formats";
import type { ToolWords } from "./tool-presentation";

export interface ArgumentLine {
  /** The argument's own key (unique within a call). */
  key: string;
  /** The humanised key. */
  label: string;
  /** The value in words, at most `maxValue` characters. */
  value: string;
  /** The value is hidden (a secret-looking key). */
  masked?: boolean;
  /** Shown, but looks like a secret: left out of session recordings. */
  secret?: boolean;
}

export interface ArgumentSummary {
  lines: ArgumentLine[];
  /** Arguments not shown (past `maxLines`). */
  more: number;
}

/** Words that make a key a secret on their own ("access_token"). */
const SECRET_WORDS = new Set([
  "apikey",
  "auth",
  "authorization",
  "cookie",
  "cookies",
  "credential",
  "credentials",
  "cvc",
  "cvv",
  "passphrase",
  "passwd",
  "password",
  "otp",
  "pin",
  "secret",
  "token",
]);

/** Word pairs that do ("api_key", "privateKey"). */
const SECRET_PAIRS = ["api key", "private key", "access key", "session id"];

export const MASK = "••••••";

const ACRONYMS: Record<string, string> = {
  api: "API",
  cc: "CC",
  bcc: "BCC",
  csv: "CSV",
  html: "HTML",
  id: "ID",
  ids: "IDs",
  json: "JSON",
  pdf: "PDF",
  url: "URL",
  urls: "URLs",
};

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function wordsOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/**
 * "markdown_text", "markdownText", "Markdown-Text" -> "Markdown text"; an
 * empty key stays empty (the caller words it).
 */
export function humanizeKey(key: string): string {
  const words = wordsOf(key);
  if (words.length === 0) {
    return key;
  }
  return words
    .map((word, index) => {
      const acronym = ACRONYMS[word];
      if (acronym) {
        return acronym;
      }
      return index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    })
    .join(" ");
}

/** A key whose value must not be shown: "password", "access_token", "apiKey". */
export function isSecretKey(key: string): boolean {
  const words = wordsOf(key);
  const joined = ` ${words.join(" ")} `;
  return (
    words.some((word) => SECRET_WORDS.has(word)) ||
    SECRET_PAIRS.some((pair) => joined.includes(` ${pair} `))
  );
}

/** `text` cut to `max` user-perceived characters, with an ellipsis. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  if (segmenter) {
    let out = "";
    let count = 0;
    for (const { segment } of segmenter.segment(text)) {
      if (count === max - 1) {
        return `${out.trimEnd()}…`;
      }
      out += segment;
      count++;
    }
    return out;
  }
  return `${Array.from(text)
    .slice(0, max - 1)
    .join("")
    .trimEnd()}…`;
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function describeCollection(
  value: object,
  maxValue: number,
  words: ToolWords,
): string {
  const { t, locale } = words;
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return t("arguments.none");
    }
    return value.every(isPrimitive)
      ? truncate(
          listFormat(locale, { type: "unit", style: "short" }).format(
            value.map((item) => describeValue(item, maxValue, words)),
          ),
          maxValue,
        )
      : t("arguments.items", { count: value.length });
  }
  const count = Object.keys(value).length;
  return count === 0 ? t("arguments.none") : t("arguments.fields", { count });
}

/** One value in words; nested values are summarised, never expanded. */
function describeValue(
  value: unknown,
  maxValue: number,
  words: ToolWords,
): string {
  const { t, locale } = words;
  switch (typeof value) {
    case "boolean":
      return value ? t("arguments.yes") : t("arguments.no");
    case "number":
      return Number.isFinite(value)
        ? numberFormat(locale).format(value)
        : t("arguments.none");
    case "string": {
      const text = value.replace(/\s+/g, " ").trim();
      return text ? truncate(text, maxValue) : t("arguments.empty");
    }
    case "object":
      return value === null
        ? t("arguments.none")
        : describeCollection(value, maxValue, words);
    default:
      return t("arguments.none");
  }
}

/**
 * The arguments of one call as label/value lines, in the model's order,
 * at most `maxLines` of them.
 */
export function summarizeArguments(
  args: unknown,
  words: ToolWords,
  {
    maxLines = 6,
    maxValue = 140,
  }: { maxLines?: number; maxValue?: number } = {},
): ArgumentSummary {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return { lines: [], more: 0 };
  }
  const entries = Object.entries(args).filter(
    ([, value]) => value !== undefined,
  );
  const lines = entries.slice(0, maxLines).map(([key, value]) => {
    const label = truncate(humanizeKey(key) || words.t("arguments.value"), 40);
    if (isSecretKey(key) && value !== null && value !== "") {
      return { key, label, value: MASK, masked: true };
    }
    return { key, label, value: describeValue(value, maxValue, words) };
  });
  return { lines, more: Math.max(0, entries.length - maxLines) };
}

/** Nesting shown as lines of its own; deeper values are written out as sent. */
const MAX_NESTING = 12;

function exactValue(value: unknown, words: ToolWords): string {
  if (typeof value === "object" && value && Object.keys(value).length > 0) {
    return markInvisible(JSON.stringify(value));
  }
  if (typeof value === "number") {
    // As it is sent: a format would round it.
    return String(value);
  }
  return typeof value === "string" && value !== ""
    ? markInvisible(value)
    : describeValue(value, Number.POSITIVE_INFINITY, words);
}

/**
 * Every value of a call, however deep, whole and as it is sent: for a request
 * that waits for the user's answer, where what the card does not show is what
 * a planted instruction would hide. Nothing is cut or
 * masked, and characters nobody sees are spelled out.
 */
export function everyArgument(
  args: unknown,
  words: ToolWords,
): (ArgumentLine & { secret: boolean })[] {
  const lines: (ArgumentLine & { secret: boolean })[] = [];
  const walk = (value: unknown, path: string[], label: string[]) => {
    const nested =
      typeof value === "object" && value !== null && path.length < MAX_NESTING
        ? Object.entries(value)
        : [];
    if (nested.length === 0) {
      lines.push({
        key: JSON.stringify(path),
        label: label.join(" › "),
        value: exactValue(value, words),
        secret: path.some(isSecretKey),
      });
      return;
    }
    for (const [key, entry] of nested) {
      const name = Array.isArray(value)
        ? numberFormat(words.locale).format(Number(key) + 1)
        : markInvisible(humanizeKey(key)) || words.t("arguments.value");
      walk(entry, [...path, key], [...label, name]);
    }
  };
  if (typeof args === "object" && args !== null) {
    for (const [key, value] of Object.entries(args)) {
      const name = markInvisible(humanizeKey(key));
      walk(value, [key], [name || words.t("arguments.value")]);
    }
  }
  return lines;
}

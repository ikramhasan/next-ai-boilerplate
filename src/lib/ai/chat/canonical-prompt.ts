import type { ModelCallOptions } from "./model-types";

/*
 * The conversation Claude reads must be the same bytes on every request:
 * Anthropic binds each thinking block to everything before it, and refuses
 * the request ("Invalid `signature` in `thinking` block") if any of it
 * changed. Prompt caching is a byte-prefix match too.
 *
 * Text and thinking are strings and survive storage untouched, but tool
 * inputs and outputs are objects, and Postgres `jsonb` (message parts,
 * workflow events) does not keep their key order: it stores keys shortest
 * first, then by bytes. A tool result sent as `{"title":…,"url":…}` during
 * the turn would come back from the database as `{"url":…,"title":…}` on
 * the next one.
 *
 * So every request writes those objects in jsonb's own order
 * (`canonicalPrompt`, applied in `model.ts` to every call): the first send,
 * the next turn and a replay after a crash then send identical bytes,
 * whatever storage did to the order in between.
 */

const encoder = new TextEncoder();

/** Postgres jsonb key order: shorter keys (in UTF-8 bytes) first, then by bytes. */
export function compareJsonbKeys(a: string, b: string): number {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) {
    return left.length - right.length;
  }
  for (let index = 0; index < left.length; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * `value` with every plain object's keys in jsonb order, arrays in their own
 * order. Anything else (strings, numbers, bytes) is returned as it is.
 */
export function canonicalJson<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalJson(item)) as T;
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort(compareJsonbKeys)) {
    result[key] = canonicalJson(value[key]);
  }
  return result as T;
}

type Prompt = ModelCallOptions["prompt"];
type Part = Exclude<Prompt[number]["content"], string>[number];

function canonicalPart(part: Part): Part {
  if (part.type === "tool-call") {
    return { ...part, input: canonicalJson(part.input) };
  }
  if (
    part.type === "tool-result" &&
    (part.output.type === "json" || part.output.type === "error-json")
  ) {
    return {
      ...part,
      output: { ...part.output, value: canonicalJson(part.output.value) },
    };
  }
  return part;
}

/** The prompt with every tool input and output in jsonb key order. */
export function canonicalPrompt(prompt: Prompt): Prompt {
  return prompt.map((message) =>
    typeof message.content === "string"
      ? message
      : ({
          ...message,
          content: message.content.map(canonicalPart),
        } as typeof message),
  );
}

import { MAX_MCP_REQUEST_CHARS } from "./limits";
import { cut, oneLine } from "./text";

/*
 * What a server asks the user in the middle of a call ("elicitation"): a
 * small form, or a page to open. Pure and client-safe: the server reads
 * the request with it, the browser draws the form from the same fields,
 * and the answer is checked with it again on the server.
 *
 * The protocol limits a form to a flat list of strings, numbers, booleans
 * and choices. Anything else is not guessed at: the request is refused.
 */

const MAX_FIELDS = 30;
const MAX_OPTIONS = 200;
const MAX_TEXT = 10_000;

export type FieldFormat = "email" | "uri" | "date" | "date-time";
export type FieldValue = string | number | boolean | string[];

export interface FieldOption {
  value: string;
  label: string;
}

export interface RequestField {
  name: string;
  label: string;
  description?: string;
  required: boolean;
  type: "text" | "number" | "integer" | "boolean" | "single" | "multi";
  format?: FieldFormat;
  /** Characters, amount or number of choices, by type. */
  min?: number;
  max?: number;
  options?: FieldOption[];
  initial?: FieldValue;
}

export type ServerRequest =
  | { key: string; kind: "form"; message: string; fields: RequestField[] }
  | { key: string; kind: "url"; message: string; url: string };

/** The protocol's answer to one request (`ElicitResult`). */
export type RequestAnswer =
  | { action: "accept"; content?: Record<string, FieldValue> }
  | { action: "decline" }
  | { action: "cancel" };

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const FORMATS: ReadonlySet<unknown> = new Set([
  "email",
  "uri",
  "date",
  "date-time",
]);

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** `enum`, titled `oneOf`/`anyOf`, or the older `enumNames`. */
function optionsOf(schema: Loose): FieldOption[] | null {
  const titled = schema.oneOf ?? schema.anyOf;
  if (Array.isArray(titled)) {
    const options = titled.flatMap((entry) =>
      isObject(entry) && typeof entry.const === "string"
        ? [
            {
              value: entry.const,
              label: oneLine(entry.title, 200) ?? entry.const,
            },
          ]
        : [],
    );
    return options.length === titled.length ? options : null;
  }
  if (!Array.isArray(schema.enum)) {
    return null;
  }
  const names = Array.isArray(schema.enumNames) ? schema.enumNames : [];
  const options = schema.enum.flatMap((value, index) =>
    typeof value === "string"
      ? [{ value, label: oneLine(names[index], 200) ?? value }]
      : [],
  );
  return options.length === schema.enum.length ? options : null;
}

type Shape = Pick<
  RequestField,
  "type" | "format" | "min" | "max" | "options" | "initial"
>;

function choiceShape(
  type: "single" | "multi",
  schema: Loose,
  options: FieldOption[] | null,
): Shape | null {
  if (!options || options.length === 0 || options.length > MAX_OPTIONS) {
    return null;
  }
  const known = new Set(options.map((option) => option.value));
  const { default: preset } = schema;
  if (type === "single") {
    return {
      type,
      options,
      ...(typeof preset === "string" && known.has(preset)
        ? { initial: preset }
        : {}),
    };
  }
  return {
    type,
    options,
    min: count(schema.minItems),
    max: count(schema.maxItems),
    ...(Array.isArray(preset)
      ? {
          initial: preset.filter(
            (value): value is string =>
              typeof value === "string" && known.has(value),
          ),
        }
      : {}),
  };
}

function shapeOf(schema: Loose): Shape | null {
  const { type, default: preset } = schema;
  switch (type) {
    case "string":
      if (schema.enum || schema.oneOf) {
        return choiceShape("single", schema, optionsOf(schema));
      }
      return {
        type: "text",
        min: count(schema.minLength),
        max: Math.min(count(schema.maxLength) ?? MAX_TEXT, MAX_TEXT),
        ...(FORMATS.has(schema.format)
          ? { format: schema.format as FieldFormat }
          : {}),
        ...(typeof preset === "string"
          ? { initial: cut(preset, MAX_TEXT) ?? "" }
          : {}),
      };
    case "number":
    case "integer":
      return {
        type,
        min: count(schema.minimum),
        max: count(schema.maximum),
        ...(count(preset) === undefined ? {} : { initial: count(preset) }),
      };
    case "boolean":
      return { type, initial: preset === true };
    case "array":
      return choiceShape(
        "multi",
        schema,
        isObject(schema.items) ? optionsOf(schema.items) : null,
      );
    default:
      return null;
  }
}

function fieldsOf(schema: unknown): RequestField[] | null {
  if (!(isObject(schema) && isObject(schema.properties))) {
    return null;
  }
  const required = new Set(
    Array.isArray(schema.required) ? schema.required : [],
  );
  const entries = Object.entries(schema.properties);
  if (entries.length > MAX_FIELDS) {
    return null;
  }
  const fields: RequestField[] = [];
  for (const [name, property] of entries) {
    const shape = isObject(property) ? shapeOf(property) : null;
    if (!(shape && isObject(property))) {
      return null;
    }
    const description = cut(property.description, 500);
    fields.push({
      name,
      label: oneLine(property.title, 200) ?? oneLine(name, 200) ?? name,
      ...(description ? { description } : {}),
      required: required.has(name),
      ...shape,
    });
  }
  return fields;
}

/** A page a server may send the user to: https, and nothing but a page. */
function requestUrl(value: unknown): URL | null {
  try {
    const url = new URL(typeof value === "string" ? value : "");
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

/**
 * One `elicitation/create` request, or null when we cannot show it. One too
 * large is not shown either: it is stored, and read again while it waits.
 */
export function readElicitation(
  key: string,
  params: unknown,
): ServerRequest | null {
  const request = requestOf(key, params);
  return request && JSON.stringify(request).length <= MAX_MCP_REQUEST_CHARS
    ? request
    : null;
}

function requestOf(key: string, params: unknown): ServerRequest | null {
  if (!isObject(params)) {
    return null;
  }
  const message = cut(params.message, 2000) ?? "";
  if (params.mode === "url") {
    const url = requestUrl(params.url);
    return url ? { key, kind: "url", message, url: url.href } : null;
  }
  if (params.mode !== undefined && params.mode !== "form") {
    return null;
  }
  const fields = fieldsOf(params.requestedSchema);
  return fields ? { key, kind: "form", message, fields } : null;
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function hasFormat(value: string, format: FieldFormat): boolean {
  switch (format) {
    case "email":
      return EMAIL.test(value);
    case "uri":
      return URL.canParse(value);
    case "date":
      return DATE.test(value) && !Number.isNaN(Date.parse(value));
    case "date-time":
      return !Number.isNaN(Date.parse(value));
    default:
      return false;
  }
}

const within = (field: RequestField, size: number) =>
  size >= (field.min ?? Number.NEGATIVE_INFINITY) &&
  size <= (field.max ?? Number.POSITIVE_INFINITY);

/** Whether `value` is an answer the field allows (never an empty one). */
export function fieldAccepts(field: RequestField, value: unknown): boolean {
  const known = (entry: unknown) =>
    field.options?.some((option) => option.value === entry) === true;
  switch (field.type) {
    case "text":
      return (
        typeof value === "string" &&
        within(field, value.length) &&
        (!field.format || hasFormat(value, field.format))
      );
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        within(field, value)
      );
    case "integer":
      return Number.isSafeInteger(value) && within(field, value as number);
    case "boolean":
      return typeof value === "boolean";
    case "single":
      return known(value);
    case "multi":
      return (
        Array.isArray(value) &&
        new Set(value).size === value.length &&
        value.every(known) &&
        within(field, value.length)
      );
    default:
      return false;
  }
}

/** An answer left empty: allowed only where the field is optional. */
export const isBlank = (value: unknown) =>
  value === undefined || value === "" || value === null;

/** The names of the fields whose answer does not do. */
export function wrongFields(
  fields: readonly RequestField[],
  content: Readonly<Record<string, unknown>>,
): string[] {
  return fields
    .filter((field) =>
      isBlank(content[field.name])
        ? field.required
        : !fieldAccepts(field, content[field.name]),
    )
    .map((field) => field.name);
}

/** The content as the server gets it: known fields only, blanks left out. */
export function acceptedContent(
  fields: readonly RequestField[],
  content: Readonly<Record<string, unknown>>,
): Record<string, FieldValue> | null {
  if (wrongFields(fields, content).length > 0) {
    return null;
  }
  return Object.fromEntries(
    fields.flatMap((field) =>
      isBlank(content[field.name])
        ? []
        : [[field.name, content[field.name] as FieldValue]],
    ),
  );
}

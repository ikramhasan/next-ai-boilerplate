import { createHash } from "node:crypto";
import {
  MAX_MCP_CATALOGUE_CHARS,
  MAX_MCP_DESCRIPTION_CHARS,
  MAX_MCP_FIND_WORDS,
  MAX_MCP_INSTRUCTIONS_CHARS,
  MAX_MCP_LISTED,
  MAX_MCP_SCHEMA_CHARS,
  MAX_MCP_SCHEMA_DEPTH,
  MAX_MCP_TOOLS,
  MCP_FIND_RESULTS,
  MCP_FIND_SCHEMA_CHARS,
} from "./limits";
import { cut, oneLine, visibleText } from "./text";
import type {
  JsonSchema,
  McpCatalogue,
  McpPrompt,
  McpResource,
  McpTool,
} from "./types";

/*
 * A server's lists as we keep them, and the search the model finds tools
 * with. Pure. Everything here was written by whoever runs the server:
 * cleaned of characters nobody sees, cut to size, and never believed.
 */

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** JSON as Postgres stores it, its prose without hidden characters. */
function cleanJson(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    return visibleText(value).toWellFormed();
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (depth > MAX_MCP_SCHEMA_DEPTH) {
    return null;
  }
  return Array.isArray(value)
    ? value.map((entry) => cleanJson(entry, depth + 1))
    : Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
          key.replaceAll("\u0000", "").toWellFormed(),
          cleanJson(entry, depth + 1),
        ]),
      );
}

/** The schema, or undefined when it is none or too large to use. */
function schemaOf(value: unknown): JsonSchema | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const schema = cleanJson(value) as JsonSchema;
  return JSON.stringify(schema).length <= MAX_MCP_SCHEMA_CHARS
    ? schema
    : undefined;
}

/** The same JSON whatever order its keys came in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A name we can send back as it is. */
function nameOf(value: unknown, max: number): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    visibleText(value) === value &&
    value.isWellFormed()
    ? value
    : undefined;
}

function toolOf(value: unknown): McpTool | null {
  if (!isObject(value)) {
    return null;
  }
  const name = nameOf(value.name, 200);
  const inputSchema = schemaOf(value.inputSchema);
  if (!(name && inputSchema)) {
    return null;
  }
  const hints = isObject(value.annotations) ? value.annotations : {};
  const title = oneLine(value.title ?? hints.title, 200);
  const description = cut(value.description, MAX_MCP_DESCRIPTION_CHARS);
  const outputSchema = schemaOf(value.outputSchema);
  return {
    name,
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    inputSchema,
    ...(outputSchema ? { outputSchema } : {}),
    ...(hints.readOnlyHint === true ? { readOnlyHint: true } : {}),
    ...(hints.destructiveHint === true ? { destructiveHint: true } : {}),
    // Over what the server sent, not what we cut it to: a change past the
    // cut is a change too.
    fingerprint: createHash("sha256")
      .update(
        canonical({
          name,
          title: value.title,
          description: value.description,
          inputSchema: value.inputSchema,
          outputSchema: value.outputSchema,
          annotations: value.annotations,
        }),
      )
      .digest("base64url"),
  };
}

function resourceOf(value: unknown): McpResource | null {
  if (!isObject(value)) {
    return null;
  }
  const template = value.uri === undefined;
  const uri = nameOf(template ? value.uriTemplate : value.uri, 2000);
  if (!uri) {
    return null;
  }
  const description = cut(value.description, 500);
  const mimeType = oneLine(value.mimeType, 100);
  return {
    uri,
    ...(template ? { template: true as const } : {}),
    name: oneLine(value.title ?? value.name, 200) ?? uri,
    ...(description ? { description } : {}),
    ...(mimeType ? { mimeType } : {}),
  };
}

function promptOf(value: unknown): McpPrompt | null {
  const name = isObject(value) ? nameOf(value.name, 200) : undefined;
  if (!(name && isObject(value))) {
    return null;
  }
  const title = oneLine(value.title, 200);
  const description = cut(value.description, 500);
  const args = Array.isArray(value.arguments) ? value.arguments : [];
  return {
    name,
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    arguments: args.slice(0, 30).flatMap((entry) => {
      const argument = isObject(entry) ? nameOf(entry.name, 200) : undefined;
      if (!(argument && isObject(entry))) {
        return [];
      }
      const about = cut(entry.description, 500);
      return [
        {
          name: argument,
          ...(about ? { description: about } : {}),
          ...(entry.required === true ? { required: true } : {}),
        },
      ];
    }),
  };
}

function kept<T>(
  values: readonly unknown[],
  read: (value: unknown) => T | null,
  keyOf: (entry: T) => string,
  max: number,
): T[] {
  const entries = new Map<string, T>();
  for (const value of values) {
    const entry = entries.size < max ? read(value) : null;
    // The first of two with one name: a later one cannot replace it.
    if (entry && !entries.has(keyOf(entry))) {
      entries.set(keyOf(entry), entry);
    }
  }
  return [...entries.values()];
}

export function buildCatalogue(lists: {
  tools: readonly unknown[];
  resources: readonly unknown[];
  templates: readonly unknown[];
  prompts: readonly unknown[];
  completions: boolean;
  instructions?: string | undefined;
}): McpCatalogue {
  const instructions = cut(lists.instructions, MAX_MCP_INSTRUCTIONS_CHARS);
  const catalogue: McpCatalogue = {
    tools: kept(lists.tools, toolOf, (tool) => tool.name, MAX_MCP_TOOLS),
    resources: kept(
      [...lists.resources, ...lists.templates],
      resourceOf,
      (resource) => resource.uri,
      MAX_MCP_LISTED,
    ),
    prompts: kept(
      lists.prompts,
      promptOf,
      (prompt) => prompt.name,
      MAX_MCP_LISTED,
    ),
    completions: lists.completions,
    ...(instructions ? { instructions } : {}),
  };
  // Many large tools: the last ones go until the row has a sane size.
  while (
    catalogue.tools.length > 0 &&
    JSON.stringify(catalogue).length > MAX_MCP_CATALOGUE_CHARS
  ) {
    catalogue.tools.length = Math.floor(catalogue.tools.length * 0.8);
  }
  return catalogue;
}

/** Words of a name or sentence: "createIssue_v2" → create, issue, v2. */
function wordsOf(text: string): string[] {
  return (
    text
      .replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  );
}

/** How well `text` covers the words asked for: a whole word beats a start. */
function coverage(query: readonly string[], text: string | undefined): number {
  if (!text) {
    return 0;
  }
  const words = new Set(wordsOf(text));
  const all = [...words];
  let score = 0;
  for (const word of query) {
    if (words.has(word)) {
      score += 2;
    } else if (
      word.length >= 3 &&
      all.some(
        (other) =>
          other.startsWith(word) ||
          (other.length >= 4 && word.startsWith(other)),
      )
    ) {
      score += 1;
    }
  }
  return score;
}

interface Named {
  /** The server's name. */
  server: string;
}

/** Entries that match the query, best first; ties keep their order. */
function ranked<T extends Named>(
  entries: readonly T[],
  query: string,
  texts: (entry: T) => { strong: string; weak: string | undefined },
): T[] {
  const words = [...new Set(wordsOf(query))].slice(0, MAX_MCP_FIND_WORDS);
  return entries
    .map((entry) => {
      const { strong, weak } = texts(entry);
      return {
        entry,
        score:
          3 * coverage(words, strong) +
          coverage(words, weak) +
          0.5 * coverage(words, entry.server),
      };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
}

export type FoundTool = Named & { tool: McpTool };
export type FoundResource = Named & { resource: McpResource };

/** The tools for a task, as many as fit with their schemas. */
export function findTools(
  servers: readonly { name: string; catalogue: McpCatalogue }[],
  query: string,
): FoundTool[] {
  const all = servers.flatMap(({ name, catalogue }) =>
    catalogue.tools.map((tool) => ({ server: name, tool })),
  );
  const exact = all.filter(({ tool }) => tool.name === query.trim());
  const best = exact.length
    ? exact
    : ranked(all, query, ({ tool }) => ({
        strong: `${tool.name} ${tool.title ?? ""}`,
        weak: tool.description,
      }));
  const found: FoundTool[] = [];
  let budget = MCP_FIND_SCHEMA_CHARS;
  for (const entry of best.slice(0, MCP_FIND_RESULTS)) {
    budget -= JSON.stringify([
      entry.tool.inputSchema,
      entry.tool.outputSchema,
    ]).length;
    if (budget < 0 && found.length > 0) {
      break;
    }
    found.push(entry);
  }
  return found;
}

export function findResources(
  servers: readonly { name: string; catalogue: McpCatalogue }[],
  query: string,
): FoundResource[] {
  const all = servers.flatMap(({ name, catalogue }) =>
    catalogue.resources.map((resource) => ({ server: name, resource })),
  );
  return ranked(all, query, ({ resource }) => ({
    strong: `${resource.name} ${resource.uri}`,
    weak: resource.description,
  })).slice(0, MCP_FIND_RESULTS);
}

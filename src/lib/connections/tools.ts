import { log } from "@/lib/log";
import "server-only";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { connectionTool } from "@/db/schema/connection";
import { getBackend, type ToolMetadata } from "./backend";
import { connectionsSource } from "./config";
import { MetaToolError } from "./errors";
import { TOOL_LOOKUP_CONCURRENCY, TOOL_METADATA_TTL_MS } from "./limits";
import { getChatSessionId } from "./sessions";
import { humanizeToolSlug } from "./tool-output";
import type { MetaToolSlug } from "./types";

/*
 * What the chat's connection tools call: run a Composio meta tool for the
 * run's owner in the chat's session, and tell read-only tools from writes
 * (writes may need the user's approval).
 */

/**
 * Run a meta tool for `userId` in `chatId` (which must be theirs). Returns
 * Composio's `data` when the call completed; any other outcome throws
 * `MetaToolError` with Composio's message, for the model to read. Cap the
 * result with `capToolOutput` before handing it to the model.
 */
export async function executeMetaTool(
  { userId, chatId }: { userId: string; chatId: string },
  slug: MetaToolSlug,
  args: Record<string, unknown>,
): Promise<unknown> {
  const sessionId = await getChatSessionId(userId, chatId);
  const response = await getBackend().executeMeta(sessionId, slug, args);
  if (response.result_type === "completed") {
    return response.data;
  }
  // A failure can come with a null `error` and the reason in `data`.
  throw new MetaToolError(
    response.result_type,
    response.error ?? messageIn(response.data),
  );
}

function messageIn(data: unknown): string | null {
  if (typeof data !== "object" || data === null) {
    return null;
  }
  for (const key of ["error", "message"] as const) {
    const value = (data as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return null;
}

export interface ToolClassification {
  slug: string;
  name: string;
  toolkitSlug: string;
  readOnly: boolean;
}

const WRITE_HINTS = ["createHint", "updateHint", "destructiveHint"];

/** Read-only only when Composio says so and says nothing to the contrary. */
function isReadOnly(tags: readonly string[]): boolean {
  return (
    tags.includes("readOnlyHint") &&
    !tags.some((tag) => WRITE_HINTS.includes(tag))
  );
}

/** An unknown tool, or one whose lookup failed: treated as a write. */
function unknownTool(slug: string): ToolClassification {
  return {
    slug,
    name: humanizeToolSlug(slug),
    toolkitSlug: (slug.split("_")[0] ?? slug).toLowerCase(),
    readOnly: false,
  };
}

/**
 * Classify tools as read-only or writes, from `connection_tool` when
 * fetched within the TTL, else from Composio (a few lookups at a time).
 * Anything Composio does not know or fails to answer is a write.
 * One entry per distinct slug, in first-seen order.
 */
export async function classifyTools(
  slugs: readonly string[],
): Promise<ToolClassification[]> {
  const distinct = [...new Set(slugs.filter(Boolean))];
  if (distinct.length === 0) {
    return [];
  }
  // Only this backend's classifications: the mock's never decide whether
  // a real write needs approval.
  const source = connectionsSource();
  const fresh = await db
    .select()
    .from(connectionTool)
    .where(
      and(
        eq(connectionTool.source, source),
        inArray(connectionTool.slug, distinct),
        gt(
          connectionTool.fetchedAt,
          sql`now() - make_interval(secs => ${TOOL_METADATA_TTL_MS / 1000})`,
        ),
      ),
    );
  const known = new Map<string, ToolClassification>(
    fresh.map((row) => [
      row.slug,
      {
        slug: row.slug,
        name: row.name,
        toolkitSlug: row.toolkitSlug,
        readOnly: row.readOnly,
      },
    ]),
  );

  const missing = distinct.filter((slug) => !known.has(slug));
  const fetched = await mapWithLimit(missing, TOOL_LOOKUP_CONCURRENCY, lookUp);
  const toStore = fetched.filter((tool): tool is ToolMetadata => tool !== null);
  for (const tool of toStore) {
    known.set(tool.slug, {
      slug: tool.slug,
      name: tool.name || humanizeToolSlug(tool.slug),
      toolkitSlug: tool.toolkitSlug,
      readOnly: isReadOnly(tool.tags),
    });
  }
  if (toStore.length > 0) {
    await db
      .insert(connectionTool)
      .values(
        toStore.map((tool) => ({
          source,
          slug: tool.slug,
          toolkitSlug: tool.toolkitSlug,
          name: tool.name || humanizeToolSlug(tool.slug),
          readOnly: isReadOnly(tool.tags),
          fetchedAt: new Date(),
        })),
      )
      .onConflictDoUpdate({
        target: [connectionTool.source, connectionTool.slug],
        set: {
          toolkitSlug: sql`excluded.toolkit_slug`,
          name: sql`excluded.name`,
          readOnly: sql`excluded.read_only`,
          fetchedAt: sql`excluded.fetched_at`,
        },
      });
  }
  return distinct.map((slug) => known.get(slug) ?? unknownTool(slug));
}

/** The tool's metadata, or null when unknown or the lookup failed. */
async function lookUp(slug: string): Promise<ToolMetadata | null> {
  try {
    const tool = await getBackend().getTool(slug);
    // Only trust an answer about the tool we asked for.
    return tool?.slug === slug ? tool : null;
  } catch (error) {
    log.error(`[connections] tool lookup failed for ${slug}`, error);
    return null;
  }
}

async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index] as T);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

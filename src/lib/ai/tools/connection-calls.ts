import { log } from "@/lib/log";
import "server-only";
import { FatalError } from "workflow";
import { ensureCatalogue, getToolkit } from "@/lib/connections/catalogue";
import { manageConnectionsDataSchema } from "@/lib/connections/composio-schemas";
import {
  ConnectionNotFoundError,
  ConnectionsUnavailableError,
  ConnectionsUpstreamError,
  MetaToolError,
} from "@/lib/connections/errors";
import { capToolOutput } from "@/lib/connections/tool-output";
import { logoUrlOf } from "@/lib/connections/toolkit-rules";
import { executeMetaTool } from "@/lib/connections/tools";
import type { MetaToolSlug } from "@/lib/connections/types";
import {
  buildManageConnectionsOutput,
  type ComposioConnectionResult,
  normalizeToolkits,
  type ToolkitFacts,
} from "./connection-output";
import type { ToolContext } from "./run-tool";
import type {
  ComposioManageConnectionsInput,
  ManageConnectionsOutput,
} from "./schemas";

/*
 * The server side of the read-only connection tools, run inside their
 * steps (`composio-*.ts`). The user and chat always come from the run
 * (`ToolContext`), never from the model's input.
 */

type Owner = Pick<ToolContext, "userId" | "chatId">;

/**
 * The error a connection tool step throws. `FatalError` fails the call at
 * once and the model reads its message; anything else is retried by the
 * runtime (a database blip, and Composio's retryable failures when
 * `retryUpstream`).
 */
export function connectionStepError(
  error: unknown,
  { retryUpstream }: { retryUpstream: boolean },
): unknown {
  if (error instanceof MetaToolError) {
    return new FatalError(error.message);
  }
  if (error instanceof ConnectionsUnavailableError) {
    return new FatalError("Connections to other apps are not available.");
  }
  if (error instanceof ConnectionNotFoundError) {
    return new FatalError("This chat no longer exists.");
  }
  if (error instanceof ConnectionsUpstreamError) {
    return retryUpstream && error.retryable
      ? error
      : new FatalError(error.message);
  }
  return error;
}

/**
 * Run a read-only meta tool (search, get-schemas) and return Composio's
 * `data`, capped. Running it twice is harmless.
 */
export async function runReadOnlyMetaTool(
  owner: Owner,
  slug: Extract<
    MetaToolSlug,
    "COMPOSIO_SEARCH_TOOLS" | "COMPOSIO_GET_TOOL_SCHEMAS"
  >,
  args: Record<string, unknown>,
): Promise<unknown> {
  try {
    return capToolOutput(
      await executeMetaTool(
        { userId: owner.userId, chatId: owner.chatId },
        slug,
        args,
      ),
    );
  } catch (error) {
    throw connectionStepError(error, { retryUpstream: true });
  }
}

/** Name, logo and auth kind of each toolkit our catalogue knows. */
async function toolkitFacts(
  slugs: readonly string[],
): Promise<Map<string, ToolkitFacts>> {
  try {
    await ensureCatalogue();
  } catch (error) {
    // Names fall back to slugs; Composio still answers for each toolkit.
    log.warn("[connections] catalogue unavailable", error);
  }
  const facts = new Map<string, ToolkitFacts>();
  for (const slug of slugs) {
    const toolkit = await getToolkit(slug);
    if (toolkit) {
      facts.set(slug, {
        name: toolkit.name,
        logoUrl: logoUrlOf(toolkit.logoUrl),
        authKind: toolkit.authKind,
      });
    }
  }
  return facts;
}

/**
 * Check (and start, for the ones not connected) the connections of the
 * toolkits. Composio leaves a pending connection and a link; we keep only
 * the status: the chat's Connect card mints its own fresh link.
 */
export async function manageConnections(
  owner: Owner,
  input: ComposioManageConnectionsInput,
): Promise<ManageConnectionsOutput> {
  const toolkits = normalizeToolkits(input.toolkits);
  const facts = await toolkitFacts(toolkits);
  // Toolkits we know cannot be connected are not sent to Composio.
  const ask = toolkits.filter(
    (slug) => facts.get(slug)?.authKind !== "unavailable",
  );
  let results: Record<string, ComposioConnectionResult> | null = {};
  if (ask.length > 0) {
    let data: unknown;
    try {
      data = await executeMetaTool(
        { userId: owner.userId, chatId: owner.chatId },
        "COMPOSIO_MANAGE_CONNECTIONS",
        // Never `reinitiate_all`: it replaces a working connection, and the
        // model may not take one away (only the user, on the page).
        {
          toolkits: ask,
          ...(input.session_id ? { session_id: input.session_id } : {}),
        },
      );
    } catch (error) {
      throw connectionStepError(error, { retryUpstream: true });
    }
    const parsed = manageConnectionsDataSchema.safeParse(data);
    if (parsed.success) {
      results = {};
      for (const [key, result] of Object.entries(parsed.data.results)) {
        const entry = { status: result.status };
        results[key.toLowerCase()] = entry;
        results[result.toolkit.toLowerCase()] ??= entry;
      }
    } else {
      log.warn(
        "[connections] unreadable manage-connections answer",
        parsed.error.issues[0],
      );
      results = null;
    }
  }
  return buildManageConnectionsOutput(toolkits, results, facts);
}

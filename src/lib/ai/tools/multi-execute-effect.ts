import "server-only";
import { and, eq } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/db/client";
import { toolEffect } from "@/db/schema/chat";
import {
  ConnectionNotFoundError,
  ConnectionsUnavailableError,
  ConnectionsUpstreamError,
  MetaToolError,
} from "@/lib/connections/errors";
import { getChatSessionId } from "@/lib/connections/sessions";
import { capToolOutput } from "@/lib/connections/tool-output";
import { classifyTools, executeMetaTool } from "@/lib/connections/tools";
import type { SandboxToolSlug } from "@/lib/connections/types";
import { connectionStepError } from "./connection-calls";
import {
  UNKNOWN_OUTCOME_OUTPUT,
  unknownOutcomeMessage,
} from "./connection-output";
import { type ComposioMultiExecuteInput, MULTI_EXECUTE_TOOL } from "./schemas";

/**
 * Run a `COMPOSIO_MULTI_EXECUTE_TOOL` batch for the run's owner, at most
 * once per tool call id when it holds a write.
 *
 * The step runs at least once and maybe twice (a crash, a redelivery), and
 * a third-party write cannot be taken back, so a batch with any tool that
 * is not read-only (unknown tools count as writes) is claimed first:
 *
 * 1. A `done` record: return the recorded result (or fail with the
 *    recorded error) without calling Composio.
 * 2. A `started` record: an earlier execution died during the call, and
 *    nobody knows whether Composio ran it. Do not run it again: return
 *    `UNKNOWN_OUTCOME_OUTPUT`, which tells the model to check first.
 * 3. Otherwise claim the key (`started`), call Composio once (no retries:
 *    the backend makes none for meta execute, and a timeout or lost
 *    connection fails the call with "outcome unknown", leaving the claim),
 *    then record `done` with the capped result.
 *
 * A batch of only read-only tools just runs again.
 */
export async function multiExecuteOnce(input: {
  userId: string;
  chatId: string;
  toolCallId: string;
  args: ComposioMultiExecuteInput;
  beforeCall: BeforeCall;
}): Promise<unknown> {
  const owner = { userId: input.userId, chatId: input.chatId };
  const classified = await classifyTools(
    input.args.tools.map((tool) => tool.tool_slug),
  );
  const containsWrite =
    classified.length === 0 || classified.some((tool) => !tool.readOnly);
  try {
    // A missing chat or connections that are off fail here, before any
    // claim is made.
    await getChatSessionId(owner.userId, owner.chatId);
  } catch (error) {
    throw connectionStepError(error, { retryUpstream: false });
  }

  if (!containsWrite) {
    await input.beforeCall();
    try {
      return capToolOutput(
        await executeMetaTool(owner, MULTI_EXECUTE_TOOL, input.args),
      );
    } catch (error) {
      throw executeError(error, false);
    }
  }

  return executeMetaOnce(
    owner,
    MULTI_EXECUTE_TOOL,
    input.toolCallId,
    input.args,
    input.beforeCall,
  );
}

/**
 * Run code in Composio's sandbox for the run's owner, at most once per tool
 * call id: the code can write through the user's connections, so every call
 * counts as a write (steps 1 to 3 above).
 */
export async function sandboxOnce(
  {
    userId,
    chatId,
    toolCallId,
    beforeCall,
  }: Owner & { toolCallId: string; beforeCall: BeforeCall },
  slug: SandboxToolSlug,
  args: Record<string, unknown>,
): Promise<unknown> {
  const owner = { userId, chatId };
  try {
    await getChatSessionId(userId, chatId);
  } catch (error) {
    throw connectionStepError(error, { retryUpstream: false });
  }
  return executeMetaOnce(owner, slug, toolCallId, args, beforeCall);
}

type Owner = { userId: string; chatId: string };

/**
 * Runs (and may refuse, by throwing) only when Composio is about to be
 * called: never for a recorded result, or a call that already happened
 * would be reported as refused (`beforeAppCalls`).
 */
type BeforeCall = () => Promise<void>;

/** Claim the tool call id, call Composio once and record the result. */
async function executeMetaOnce(
  owner: Owner,
  slug: typeof MULTI_EXECUTE_TOOL | SandboxToolSlug,
  toolCallId: string,
  args: Record<string, unknown>,
  beforeCall: BeforeCall,
): Promise<unknown> {
  const key = effectKey(toolCallId, slug);
  const existing = await readEffect(key, owner.userId);
  if (existing) {
    return replay(existing);
  }
  await beforeCall();
  const [claimed] = await db
    .insert(toolEffect)
    .values({
      key,
      userId: owner.userId,
      toolName: slug,
      status: "started",
    })
    .onConflictDoNothing({ target: toolEffect.key })
    .returning({ key: toolEffect.key });
  if (!claimed) {
    // Another execution claimed it a moment ago.
    const other = await readEffect(key, owner.userId);
    return other ? replay(other) : UNKNOWN_OUTCOME_OUTPUT;
  }

  let data: unknown;
  try {
    data = await executeMetaTool(owner, slug, args);
  } catch (error) {
    if (definitelyNotRun(error)) {
      const message = (
        connectionStepError(error, { retryUpstream: false }) as
          | Error
          | undefined
      )?.message;
      await recordDone(key, {
        ok: false,
        error: message || "The tool call failed.",
      });
    }
    throw executeError(error, true);
  }
  const output = capToolOutput(data);
  await recordDone(key, { ok: true, output });
  return output;
}

export function effectKey(
  toolCallId: string,
  slug: string = MULTI_EXECUTE_TOOL,
): string {
  return `${slug}:${toolCallId}`;
}

type Recorded = { ok: true; output: unknown } | { ok: false; error: string };

async function readEffect(key: string, userId: string) {
  const [row] = await db
    .select({ status: toolEffect.status, result: toolEffect.result })
    .from(toolEffect)
    .where(and(eq(toolEffect.key, key), eq(toolEffect.userId, userId)));
  return row ?? null;
}

function replay(row: { status: "started" | "done"; result: unknown }) {
  if (row.status === "started") {
    return UNKNOWN_OUTCOME_OUTPUT;
  }
  const recorded = row.result as Recorded | null;
  if (recorded?.ok === false) {
    throw new FatalError(recorded.error);
  }
  return recorded?.ok ? recorded.output : UNKNOWN_OUTCOME_OUTPUT;
}

async function recordDone(key: string, result: Recorded) {
  await db
    .update(toolEffect)
    .set({ status: "done", result })
    .where(eq(toolEffect.key, key));
}

/** Composio answered, or was never reached: nothing ran. */
function definitelyNotRun(error: unknown): boolean {
  return (
    error instanceof MetaToolError ||
    error instanceof ConnectionNotFoundError ||
    error instanceof ConnectionsUnavailableError ||
    (error instanceof ConnectionsUpstreamError &&
      !error.retryable &&
      error.status !== undefined)
  );
}

/**
 * The step's error. A timeout or a lost connection is never retried: it
 * fails the call saying the outcome is unknown.
 */
function executeError(error: unknown, containsWrite: boolean): unknown {
  if (definitelyNotRun(error)) {
    return connectionStepError(error, { retryUpstream: false });
  }
  if (error instanceof ConnectionsUpstreamError) {
    return new FatalError(unknownOutcomeMessage(containsWrite));
  }
  // Anything else (our own database, a bug): a read-only batch may simply
  // run again; after a claim the outcome is unknown, and so is a re-run's
  // (it finds the claim).
  return containsWrite ? new FatalError(unknownOutcomeMessage(true)) : error;
}

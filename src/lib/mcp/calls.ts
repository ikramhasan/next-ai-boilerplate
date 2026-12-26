import "server-only";
import {
  type CallToolResult,
  type InputResponses,
  isInputRequiredResult,
  ProtocolError,
  UrlElicitationRequiredError,
} from "@modelcontextprotocol/client";
import type { CallToolOutcome } from "@modelcontextprotocol/client/ext/tasks";
import { and, count, eq, lt, ne, sql } from "drizzle-orm";
import { FatalError } from "workflow";
import { resumeHook } from "workflow/api";
import { db } from "@/db/client";
import { run, toolCall, toolEffect } from "@/db/schema/chat";
import { type McpServerRow, mcpCall, mcpServer } from "@/db/schema/mcp";
import { RUN_TIMEOUTS } from "@/lib/ai/limits";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import type {
  CallServerToolInput,
  CallServerToolOutput,
  ReadServerResourceInput,
  ReadServerResourceOutput,
} from "@/lib/ai/tools/schemas";
import { log } from "@/lib/log";
import { type ServerConnection, serverError, withServer } from "./connection";
import {
  acceptedContent,
  type RequestAnswer,
  readElicitation,
  type ServerRequest,
} from "./elicitation";
import { McpClientNeededError, McpError, McpSignInError } from "./errors";
import { inputHookToken } from "./input-hook";
import {
  MAX_MCP_CALLS_AT_ONCE,
  MAX_MCP_CALLS_PER_RUN,
  MAX_MCP_INPUT_ROUNDS,
  MAX_MCP_OPEN_QUESTIONS,
  MAX_MCP_REQUEST_CHARS,
  MAX_MCP_TASK_ID_CHARS,
  MCP_TASK_POLL,
  MCP_TIMEOUTS,
} from "./limits";
import { Patience } from "./patience";
import { readResourceContents, readToolResult } from "./result";
import { seal, unseal } from "./seal";
import { ownerOf } from "./secrets";
import {
  findServerByName,
  forgetProtocol,
  isToolAllowed,
  markStale,
  recordServerError,
  resolveTool,
} from "./store";
import { cut } from "./text";
import type { McpTool } from "./types";
import { displayAddress } from "./url";

/*
 * Calling a tool on a user's server, for a run.
 *
 * A call may take several steps of the workflow (`mcp-call.ts`): the server
 * asks the user something, or turns the call into a long-running task.
 * Each step ends in a `CallStep`; `mcp_call` holds what is in between.
 *
 * - At most once. A server's word that a tool only reads is not proof, so
 *   every request that may do something claims `tool_effect` first
 *   (`once`): a step that runs again after a crash returns what was
 *   recorded, or says the outcome is unknown. It never calls again.
 * - Allowed. Whether a call asks was decided before it ran (`approval.ts`);
 *   the step checks again against the rule and the tool as they are now, so
 *   nothing that changed in between runs unasked.
 * - What the user answers goes to the server alone: sealed here until then,
 *   never in the message, `tool_call`, workflow storage or the model's
 *   context.
 */

export type CallStep =
  | { kind: "done"; output: CallServerToolOutput }
  /**
   * Waits for the user (`answerRequest` wakes the run). `still`: for the
   * same answer as before, nothing happened.
   */
  | { kind: "input"; still?: true }
  /**
   * Ask the server about its task again after this long. `soon`: there is
   * something to tell it, however long the task has run.
   */
  | { kind: "task"; waitMs: number; soon?: true };

const UNKNOWN: CallServerToolOutput = {
  outcome: "unknown",
  notes: [
    "The call was interrupted while the server was working on it, so it is not known whether it did anything. It was not repeated. Check the current state before trying again, and tell the user if you cannot.",
  ],
};

const done = (output: CallServerToolOutput): CallStep => ({
  kind: "done",
  output,
});

const failed = (text: string): CallStep => done({ outcome: "failed", text });

// --- At most once --------------------------------------------------------------

/**
 * Run `work` once for this key. A step that finds the key taken and
 * nothing recorded cannot know how far the first one got.
 */
async function once(
  context: ToolContext,
  round: string,
  work: () => Promise<CallStep>,
): Promise<CallStep> {
  const key = `callServerTool:${context.toolCallId}:${round}`;
  const [claimed] = await db
    .insert(toolEffect)
    .values({
      key,
      userId: context.userId,
      toolName: context.toolName,
      status: "started",
    })
    .onConflictDoNothing({ target: toolEffect.key })
    .returning({ key: toolEffect.key });
  if (!claimed) {
    return (await recordedStep(context, round)) ?? done(UNKNOWN);
  }
  const step = await work();
  await db
    .update(toolEffect)
    .set({ status: "done", result: step })
    .where(eq(toolEffect.key, key));
  return step;
}

/** What an earlier execution of this step did; null: there was none. */
async function recordedStep(
  context: ToolContext,
  round: string,
): Promise<CallStep | null> {
  const [row] = await db
    .select({ status: toolEffect.status, result: toolEffect.result })
    .from(toolEffect)
    .where(
      and(
        eq(toolEffect.key, `callServerTool:${context.toolCallId}:${round}`),
        eq(toolEffect.userId, context.userId),
      ),
    );
  if (!row) {
    return null;
  }
  return row.status === "done" ? (row.result as CallStep) : done(UNKNOWN);
}

// --- Before a call -------------------------------------------------------------

async function assertBudget(context: ToolContext) {
  const [row] = await db
    .select({ calls: sql<number>`count(*)::int` })
    .from(toolCall)
    .where(
      and(
        eq(toolCall.runId, context.runId),
        sql`${toolCall.toolName} in ('callServerTool', 'readServerResource')`,
        ne(toolCall.toolCallId, context.toolCallId),
      ),
    );
  if ((row?.calls ?? 0) >= MAX_MCP_CALLS_PER_RUN) {
    throw new FatalError(
      `This answer has made ${MAX_MCP_CALLS_PER_RUN} calls to the user's servers, the most it may. Answer with what you have.`,
    );
  }
}

/**
 * The user said yes to this call, or lets its like run: their mode, or the
 * rule. The same question `classifyServerCall` answered before the call.
 */
async function assertAllowed(
  context: ToolContext,
  ruled: () => Promise<boolean>,
) {
  const [row] = await db
    .select({ approval: toolCall.approval, mode: run.permissionMode })
    .from(toolCall)
    .innerJoin(run, eq(run.id, toolCall.runId))
    .where(
      and(
        eq(toolCall.runId, context.runId),
        eq(toolCall.toolCallId, context.toolCallId),
      ),
    );
  if (
    row?.approval === "approved" ||
    row?.mode === "bypass" ||
    (await ruled())
  ) {
    return;
  }
  throw new FatalError(
    "This call needs the user's approval, which it did not get. Call the tool again to ask.",
  );
}

async function serverFor(
  context: ToolContext,
  name: string,
): Promise<McpServerRow> {
  const row = await findServerByName(context.userId, name);
  if (!row) {
    throw new FatalError(
      "The user has no server with that name switched on. Call findServerTools to see their servers.",
    );
  }
  return row;
}

/** Whether a listed resource, exactly as listed: the server offered it. */
const isListedResource = (row: McpServerRow, uri: string) =>
  row.catalogue.resources.some(
    (resource) => !resource.template && resource.uri === uri,
  );

/**
 * For the approval decision: whether the call may run without asking. A
 * server or tool that is not there runs too: the step says so and does
 * nothing.
 */
export async function runsUnasked(
  userId: string,
  toolName: "callServerTool" | "readServerResource",
  input: { server?: unknown; tool?: unknown; uri?: unknown },
): Promise<boolean> {
  const row =
    typeof input.server === "string"
      ? await findServerByName(userId, input.server)
      : null;
  if (!row) {
    return true;
  }
  if (toolName === "readServerResource") {
    return typeof input.uri === "string" && isListedResource(row, input.uri);
  }
  return (
    typeof input.tool === "string" && (await isToolAllowed(row, input.tool))
  );
}

// --- The state between steps ---------------------------------------------------

const byCall = (context: { userId: string; toolCallId: string }) =>
  and(
    eq(mcpCall.toolCallId, context.toolCallId),
    eq(mcpCall.userId, context.userId),
  );

/** False: the user has as many calls going as they may. */
async function openCall(
  context: ToolContext,
  serverId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`mcp-calls:${context.userId}`}, 0))`,
    );
    // What a run that died left behind.
    await tx
      .delete(mcpCall)
      .where(
        and(
          eq(mcpCall.userId, context.userId),
          lt(mcpCall.createdAt, new Date(Date.now() - RUN_TIMEOUTS.totalMs)),
        ),
      );
    const [others] = await tx
      .select({ calls: count() })
      .from(mcpCall)
      .where(
        and(
          eq(mcpCall.userId, context.userId),
          ne(mcpCall.toolCallId, context.toolCallId),
        ),
      );
    if ((others?.calls ?? 0) >= MAX_MCP_CALLS_AT_ONCE) {
      return false;
    }
    await tx
      .insert(mcpCall)
      .values({
        toolCallId: context.toolCallId,
        userId: context.userId,
        chatId: context.chatId,
        serverId,
      })
      .onConflictDoNothing();
    return true;
  });
}

async function closeCall(context: ToolContext) {
  await db.delete(mcpCall).where(byCall(context));
}

async function readCall(context: ToolContext) {
  const [row] = await db
    .select({ call: mcpCall, server: mcpServer })
    .from(mcpCall)
    .innerJoin(mcpServer, eq(mcpServer.id, mcpCall.serverId))
    .where(byCall(context));
  return row ?? null;
}

type Answers = Record<string, RequestAnswer>;

const readAnswers = (row: {
  toolCallId: string;
  sealedAnswers: string | null;
}) =>
  unseal<Answers>(row.sealedAnswers, ownerOf(row.toolCallId, "answers")) ?? {};

/** The server's questions, or null when it asks for what we never offered. */
function requestsOf(
  inputRequests: Record<string, unknown> | undefined,
): { requests: ServerRequest[]; refused: Answers } | null {
  const requests: ServerRequest[] = [];
  const refused: Answers = {};
  for (const [key, value] of Object.entries(inputRequests ?? {})) {
    const { method, params } = (value ?? {}) as {
      method?: unknown;
      params?: unknown;
    };
    if (method !== "elicitation/create") {
      return null;
    }
    const request = readElicitation(key, params);
    if (request && requests.length < 10) {
      requests.push(request);
    } else {
      refused[key] = { action: "cancel" };
    }
  }
  return { requests, refused };
}

async function saveQuestions(
  context: ToolContext,
  input: { requests: ServerRequest[]; refused: Answers; state?: string },
) {
  await db
    .update(mcpCall)
    .set({
      requests: input.requests,
      sealedAnswers: seal(
        input.refused,
        ownerOf(context.toolCallId, "answers"),
      ),
      sealedState:
        input.state === undefined
          ? null
          : seal(input.state, ownerOf(context.toolCallId, "state")),
    })
    .where(byCall(context));
}

// --- The request itself --------------------------------------------------------

const PROGRESS_EVERY_MS = 1000;

/** Notes how far the call is, at most once a second. */
function progressWriter(context: ToolContext, patience: Patience) {
  let last = 0;
  return (progress: { progress: number; total?: number | undefined }) => {
    patience.extend();
    const { total } = progress;
    if (!total || total <= 0 || Date.now() - last < PROGRESS_EVERY_MS) {
      return;
    }
    last = Date.now();
    const percent = Math.round(
      Math.min(Math.max(progress.progress / total, 0), 1) * 100,
    );
    db.update(mcpCall)
      .set({ percent })
      .where(byCall(context))
      .catch(() => undefined);
  };
}

const ANSWER_POLL_MS = 700;

/** By user: questions a step of this process holds a connection open for. */
const openQuestions = new Map<string, number>();

/**
 * Servers of the older protocol ask on the open connection: the step
 * itself waits for the answer. The newer one ends the request instead, and
 * the workflow waits (`CallStep`).
 */
function answerOnConnection(
  { client }: ServerConnection,
  context: ToolContext,
  patience: Patience,
) {
  let asked = 0;
  client.setRequestHandler("elicitation/create", async (request) => {
    const key = `q${++asked}`;
    const read = readElicitation(key, request.params);
    const open = openQuestions.get(context.userId) ?? 0;
    if (
      !read ||
      asked > MAX_MCP_INPUT_ROUNDS ||
      open >= MAX_MCP_OPEN_QUESTIONS
    ) {
      return { action: "cancel" as const };
    }
    openQuestions.set(context.userId, open + 1);
    patience.pause();
    try {
      await changeQuestions(context, (questions) => [...questions, read]);
      const answer = await waitForAnswer(context, key, patience.signal);
      return answer as { action: "accept" };
    } finally {
      patience.resume();
      const now = (openQuestions.get(context.userId) ?? 1) - 1;
      if (now > 0) {
        openQuestions.set(context.userId, now);
      } else {
        openQuestions.delete(context.userId);
      }
    }
  });
}

/** Add or take a question beside others that are open. */
async function changeQuestions(
  context: ToolContext,
  change: (questions: ServerRequest[]) => ServerRequest[],
) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ requests: mcpCall.requests })
      .from(mcpCall)
      .where(byCall(context))
      .for("update");
    if (row) {
      await tx
        .update(mcpCall)
        .set({ requests: change(row.requests as ServerRequest[]) })
        .where(byCall(context));
    }
  });
}

async function waitForAnswer(
  context: ToolContext,
  key: string,
  signal: AbortSignal,
): Promise<RequestAnswer> {
  const until = Date.now() + MCP_TIMEOUTS.inputOpen;
  while (Date.now() < until && !signal.aborted) {
    const [row] = await db.select().from(mcpCall).where(byCall(context));
    const answer = row ? readAnswers(row)[key] : undefined;
    if (!row || answer) {
      return answer ?? { action: "cancel" };
    }
    await new Promise((resolve) => setTimeout(resolve, ANSWER_POLL_MS));
  }
  await changeQuestions(context, (questions) =>
    questions.filter((question) => question.key !== key),
  );
  return { action: "cancel" };
}

const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

interface Attempt {
  connection: ServerConnection;
  context: ToolContext;
  input: CallServerToolInput;
  tool: McpTool;
  patience: Patience;
}

interface Extra {
  inputResponses?: InputResponses;
  requestState?: string;
}

/** One `tools/call`. */
async function request(
  { connection, context, input, tool, patience }: Attempt,
  extra: Extra,
): Promise<CallToolOutcome> {
  // The connection broke and nothing more can arrive: the SDK would wait
  // for the deadline.
  const lost = new AbortController();
  connection.onStreamEnd(() => lost.abort(new McpError("unreachable")));
  return connection.tasks.callTool(
    { name: tool.name, arguments: input.arguments ?? {}, ...extra },
    {
      signal: AbortSignal.any([patience.signal, lost.signal]),
      // `patience` decides; the SDK's own clock knows no pauses.
      timeout: 2 ** 31 - 1,
      onprogress: progressWriter(context, patience),
      allowInputRequired: true,
      // For the headers it mirrors arguments into (`x-mcp-header`). Without
      // the output schema: checking it would run the server's own regular
      // expressions in our process.
      toolDefinition: {
        name: tool.name,
        inputSchema: tool.inputSchema as { type: "object" },
      },
    },
  );
}

const pollDelay = (wanted: unknown) =>
  Math.min(
    Math.max(
      typeof wanted === "number" ? wanted : MCP_TASK_POLL.fallback,
      MCP_TASK_POLL.min,
    ),
    MCP_TASK_POLL.max,
  );

async function finished(
  context: ToolContext,
  result: CallToolResult,
): Promise<CallStep> {
  try {
    const content = await readToolResult(result, context);
    return done({ outcome: result.isError ? "failed" : "done", ...content });
  } catch (error) {
    // Ours to answer for, not the server's: it did its part.
    log.error("[mcp] could not keep a call's result", error);
    return done({
      outcome: "unknown",
      notes: [
        "The server ran the call, but its result could not be kept here. Check the current state before trying again.",
      ],
    });
  }
}

const NOT_OFFERED =
  "The server asked for something this app does not offer servers (its model, or files).";

/** What one answer of the server means: a step's end, or a request again. */
async function settleOutcome(
  { context }: Attempt,
  outcome: CallToolOutcome,
): Promise<CallStep | { again: Extra }> {
  if (outcome.kind === "task") {
    const { taskId, pollIntervalMs } = outcome.task;
    if (taskId.length > MAX_MCP_TASK_ID_CHARS) {
      return lostTask("The server's task cannot be followed.");
    }
    await db
      .update(mcpCall)
      .set({ taskId, requests: [], sealedAnswers: null })
      .where(byCall(context));
    return { kind: "task", waitMs: pollDelay(pollIntervalMs) };
  }
  const { result } = outcome;
  if (!isInputRequiredResult(result)) {
    return finished(context, result);
  }
  const asked = requestsOf(result.inputRequests);
  if (!asked) {
    return failed(NOT_OFFERED);
  }
  const state = result.requestState;
  if (state !== undefined && state.length > MAX_MCP_REQUEST_CHARS) {
    return failed("The server's request was too large.");
  }
  if (asked.requests.length > 0) {
    await saveQuestions(context, {
      ...asked,
      ...(state === undefined ? {} : { state }),
    });
    return { kind: "input" };
  }
  const refused = Object.keys(asked.refused).length > 0;
  return {
    again: {
      ...(refused ? { inputResponses: asked.refused as InputResponses } : {}),
      ...(state === undefined ? {} : { requestState: state }),
    },
  };
}

/**
 * An older server that will not run the call before the user has been to a
 * page of its. It is called again once they say they have (`resumeCall`).
 */
async function askToOpen(
  context: ToolContext,
  error: UrlElicitationRequiredError,
): Promise<CallStep> {
  const requests = error.elicitations.slice(0, 5).flatMap((params, index) => {
    const read = readElicitation(`u${index}`, { ...params, mode: "url" });
    return read ? [read] : [];
  });
  if (requests.length === 0) {
    return failed("The server wants the user to open a page it did not name.");
  }
  await saveQuestions(context, { requests, refused: {} });
  return { kind: "input" };
}

/** Call, and go on for as long as the server only wants another request. */
async function callAndSettle(
  attempt: Attempt,
  first: Extra,
): Promise<CallStep> {
  let extra = first;
  for (let round = 0; round < MAX_MCP_INPUT_ROUNDS; round++) {
    let outcome: CallToolOutcome;
    try {
      outcome = await request(attempt, extra);
    } catch (error) {
      if (error instanceof UrlElicitationRequiredError) {
        return askToOpen(attempt.context, error);
      }
      throw error;
    }
    const settled = await settleOutcome(attempt, outcome);
    if (!("again" in settled)) {
      return settled;
    }
    extra = settled.again;
    await new Promise((resolve) => setTimeout(resolve, 500 * (round + 1)));
  }
  return failed("The server kept asking for more input.");
}

/** What an error says of what we keep about the server. */
async function learnFrom(id: string, { code }: ProtocolError) {
  if (code === UNSUPPORTED_VERSION) {
    await forgetProtocol(id);
  } else if (code === INVALID_PARAMS || code === HEADER_MISMATCH) {
    // Its tools may have changed under us.
    await markStale(id);
  }
}

/**
 * How a request that threw ends the call. The server answered with an
 * error of the protocol, or the request never got to it or was turned down
 * (`notRun`): the model may read why. Anything else, a gateway's 504 and an
 * answer that was too large included: nobody knows.
 */
async function endedBy(
  error: unknown,
  row: McpServerRow,
  signal: AbortSignal | undefined,
): Promise<CallStep> {
  if (signal?.aborted) {
    return done({ outcome: "stopped" });
  }
  if (error instanceof ProtocolError) {
    if (error.code === INTERNAL_ERROR) {
      // It broke down over the call, maybe after it had done something.
      return done(UNKNOWN);
    }
    await learnFrom(row.id, error);
    return failed(
      `The server refused the call: ${cut(error.message, 1000) ?? "no reason given"}`,
    );
  }
  const mapped = serverError(error, row);
  if (
    mapped instanceof McpSignInError ||
    mapped instanceof McpClientNeededError
  ) {
    await recordServerError(row.id, mapped);
    return done({ outcome: "needs-sign-in", notes: [SIGN_IN_NOTE] });
  }
  return mapped instanceof McpError ? brokenOff(mapped, row.id) : done(UNKNOWN);
}

async function brokenOff(error: McpError, id: string): Promise<CallStep> {
  if (!error.notRun) {
    return done(UNKNOWN);
  }
  if (error.problem === "not-mcp") {
    await forgetProtocol(id);
  }
  if (NOT_THERE.has(error.problem)) {
    await recordServerError(id, error);
  }
  return failed(error.message);
}

/** Problems of the server, not of one call. */
const NOT_THERE: ReadonlySet<string> = new Set([
  "unreachable",
  "timeout",
  "address-refused",
]);

const SIGN_IN_NOTE =
  "The server wants the user to sign in first. The app shows them how, so write no link: say in one sentence that they can sign in and tell you when they are done, then wait.";

/** Connecting failed: nothing was asked of the server's tools yet. */
async function notReached(
  error: unknown,
  row: McpServerRow,
): Promise<CallStep> {
  await recordServerError(row.id, error);
  if (
    error instanceof McpSignInError ||
    error instanceof McpClientNeededError
  ) {
    return done({ outcome: "needs-sign-in", notes: [SIGN_IN_NOTE] });
  }
  if (error instanceof McpError) {
    return failed(error.message);
  }
  throw error;
}

/** Connect, then `work` with a clock and the server's questions wired up. */
async function atServer(
  row: McpServerRow,
  context: ToolContext,
  signal: AbortSignal | undefined,
  work: (connection: ServerConnection, patience: Patience) => Promise<CallStep>,
  unreached: (error: unknown) => Promise<CallStep> = (error) =>
    notReached(error, row),
): Promise<CallStep> {
  let connected = false;
  try {
    return await withServer(
      row,
      async (connection) => {
        connected = true;
        const patience = new Patience(signal);
        let listsChanged = false;
        if (!connection.modern) {
          answerOnConnection(connection, context, patience);
          for (const list of ["tools", "resources", "prompts"] as const) {
            connection.client.setNotificationHandler(
              `notifications/${list}/list_changed`,
              () => {
                listsChanged = true;
              },
            );
          }
        }
        try {
          return await work(connection, patience);
        } finally {
          patience.end();
          // Once, however often it said so.
          if (listsChanged) {
            await markStale(row.id).catch((error: unknown) =>
              log.error("[mcp] could not mark a server's lists old", error),
            );
          }
        }
      },
      { signal },
    );
  } catch (error) {
    if (signal?.aborted) {
      return done({ outcome: "stopped" });
    }
    if (connected) {
      throw error;
    }
    return unreached(error);
  }
}

// --- The steps -----------------------------------------------------------------

/** A step ended the call: nothing is left of it but the output. */
async function settle(context: ToolContext, step: CallStep): Promise<CallStep> {
  if (step.kind === "done") {
    await closeCall(context);
  }
  return step;
}

export async function startCall(
  context: ToolContext,
  input: CallServerToolInput,
  signal: AbortSignal | undefined,
): Promise<CallStep> {
  const before = await recordedStep(context, "0");
  if (before) {
    return settle(context, before);
  }
  const named = await serverFor(context, input.server);
  const found = await resolveTool(named, input.tool);
  if (!found) {
    throw new FatalError(
      "The server has no tool with that name now. Call findServerTools to see what it has.",
    );
  }
  const { row, tool } = found;
  await assertAllowed(context, () => isToolAllowed(row, tool.name));
  await assertBudget(context);
  if (!(await openCall(context, row.id))) {
    return failed(
      `The user's servers are working on ${MAX_MCP_CALLS_AT_ONCE} calls already, the most at one time. Make this call again once others are done.`,
    );
  }
  return settle(
    context,
    await atServer(row, context, signal, (connection, patience) =>
      once(context, "0", async () => {
        const attempt = { connection, context, input, tool, patience };
        try {
          return await callAndSettle(attempt, {});
        } catch (error) {
          return endedBy(error, row, signal);
        }
      }),
    ),
  );
}

/** The request that carries the user's answers, whatever way it was asked. */
async function sendAnswers(
  attempt: Attempt,
  answers: Answers,
  requestState: string | null,
): Promise<CallStep> {
  if (attempt.connection.modern) {
    return callAndSettle(attempt, {
      inputResponses: answers as InputResponses,
      ...(requestState === null ? {} : { requestState }),
    });
  }
  // It asked with an error (`askToOpen`): call again, or not.
  return Object.values(answers).every(({ action }) => action === "accept")
    ? callAndSettle(attempt, {})
    : failed("The user did not open the page the server asked for.");
}

/** Give the server the user's answers and go on. */
export async function resumeCall(
  context: ToolContext,
  input: CallServerToolInput,
  { round, expired }: { round: number; expired: boolean },
  signal: AbortSignal | undefined,
): Promise<CallStep> {
  const before = await recordedStep(context, String(round));
  if (before) {
    return settle(context, before);
  }
  const state = await readCall(context);
  if (!state) {
    return done(UNKNOWN);
  }
  const { call, server } = state;
  const open = call.requests as ServerRequest[];
  if (open.length > 0 && !expired) {
    return { kind: "input", still: true };
  }
  const answers: Answers = {
    ...readAnswers(call),
    ...Object.fromEntries(
      open.map((request) => [request.key, { action: "cancel" as const }]),
    ),
  };
  if (call.taskId) {
    // The task lists what it still waits for: asking about it sends these.
    await db
      .update(mcpCall)
      .set({
        requests: [],
        sealedAnswers: seal(answers, ownerOf(context.toolCallId, "answers")),
      })
      .where(byCall(context));
    return { kind: "task", waitMs: 0, soon: true };
  }
  const tool = server.catalogue.tools.find(
    (entry) => entry.name === input.tool,
  ) ?? { name: input.tool, inputSchema: { type: "object" }, fingerprint: "" };
  const requestState = unseal<string>(
    call.sealedState,
    ownerOf(context.toolCallId, "state"),
  );
  return settle(
    context,
    await atServer(server, context, signal, (connection, patience) =>
      once(context, String(round), async () => {
        try {
          await db
            .update(mcpCall)
            .set({ requests: [], sealedAnswers: null, sealedState: null })
            .where(byCall(context));
          return await sendAnswers(
            { connection, context, input, tool, patience },
            answers,
            requestState,
          );
        } catch (error) {
          return endedBy(error, server, signal);
        }
      }),
    ),
  );
}

/** The task did something, nobody knows what or how much. */
const lostTask = (why: string): CallStep =>
  done({
    outcome: "unknown",
    notes: [
      `${why} It is not known how far the server got. Check the current state before trying again, and tell the user if you cannot.`,
    ],
  });

/**
 * What a task waits for: what the user answered goes (again, should the
 * last time have been lost: the server ignores what it has), what is new is
 * asked.
 */
async function feedTask(
  { tasks }: ServerConnection,
  context: ToolContext,
  { call, task }: { call: typeof mcpCall.$inferSelect; task: TaskState },
  options: { signal: AbortSignal },
): Promise<CallStep> {
  const listed = Object.entries(task.inputRequests ?? {});
  const answers = readAnswers(call);
  const asked = requestsOf(
    Object.fromEntries(listed.filter(([key]) => !(key in answers))),
  );
  if (!asked) {
    await tasks.cancel(task.taskId, options).catch(() => undefined);
    return lostTask(NOT_OFFERED);
  }
  const given = {
    ...Object.fromEntries(
      listed.flatMap(([key]) => (key in answers ? [[key, answers[key]]] : [])),
    ),
    ...asked.refused,
  };
  if (Object.keys(given).length > 0) {
    try {
      await tasks.update(task.taskId, given as InputResponses, options);
    } catch (error) {
      if (!(error instanceof ProtocolError)) {
        throw error;
      }
      await tasks.cancel(task.taskId, options).catch(() => undefined);
      return lostTask("The server did not take the user's answer.");
    }
  }
  if (asked.requests.length > 0) {
    await saveQuestions(context, {
      ...asked,
      // Still kept: the task may not have taken the earlier ones in.
      refused: { ...answers, ...asked.refused },
    });
    return { kind: "input" };
  }
  return { kind: "task", waitMs: pollDelay(task.pollIntervalMs) };
}

interface TaskState {
  taskId: string;
  pollIntervalMs?: number | undefined;
  inputRequests?: Record<string, unknown>;
}

/** Asking about the task went wrong: is it lost, or was that a blip? */
async function taskTrouble(error: unknown, row: McpServerRow) {
  if (error instanceof ProtocolError && error.code === INVALID_PARAMS) {
    return lostTask("The server no longer knows its task.");
  }
  const mapped =
    error instanceof ProtocolError ? error : serverError(error, row);
  if (
    mapped instanceof McpSignInError ||
    (mapped instanceof McpError && mapped.problem === "refused")
  ) {
    if (mapped instanceof McpSignInError) {
      await recordServerError(row.id, mapped);
    }
    return lostTask("The server lets us in no more.");
  }
  // The task goes on without us: ask again later.
  return { kind: "task" as const, waitMs: MCP_TASK_POLL.fallback };
}

/** Ask about the task the call became. Safe to repeat. */
export async function followTask(
  context: ToolContext,
  { expired }: { expired: boolean },
  signal: AbortSignal | undefined,
): Promise<CallStep> {
  const state = await readCall(context);
  if (!state?.call.taskId) {
    return done(UNKNOWN);
  }
  const { call, server } = state;
  const taskId = call.taskId as string;
  const step = await atServer(
    server,
    context,
    signal,
    async (connection, patience): Promise<CallStep> => {
      const options = { signal: patience.signal };
      if (expired) {
        await connection.tasks.cancel(taskId, options).catch(() => undefined);
        return lostTask("The task took too long, so it was asked to stop.");
      }
      const task = await connection.tasks.get(taskId, options);
      switch (task.status) {
        case "completed":
          return finished(context, task.result as CallToolResult);
        case "failed":
          return failed(
            `The server's task failed: ${cut((task as { error?: { message?: unknown } }).error?.message, 1000) ?? "no reason given"}`,
          );
        case "cancelled":
          return failed("The server cancelled its task.");
        case "input_required":
          return feedTask(
            connection,
            context,
            { call, task: task as TaskState },
            options,
          );
        default:
          return { kind: "task", waitMs: pollDelay(task.pollIntervalMs) };
      }
    },
    (error) => taskTrouble(error, server),
  ).catch((error: unknown) => taskTrouble(error, server));
  if (signal?.aborted) {
    return stopCall(context);
  }
  return settle(
    context,
    expired && step.kind !== "done"
      ? lostTask("The task took too long, and the server cannot be reached.")
      : step,
  );
}

/** The user stopped the answer while the call waited: tell the server. */
export async function stopCall(context: ToolContext): Promise<CallStep> {
  const state = await readCall(context);
  if (state?.call.taskId) {
    const { taskId } = state.call;
    await withServer(
      state.server,
      ({ tasks }) => tasks.cancel(taskId, { timeout: MCP_TIMEOUTS.setup }),
      { signal: AbortSignal.timeout(MCP_TIMEOUTS.setup) },
    ).catch(() => undefined);
  }
  await closeCall(context);
  return done({ outcome: "stopped" });
}

// --- Resources -----------------------------------------------------------------

export async function readResource(
  context: ToolContext,
  input: ReadServerResourceInput,
  signal: AbortSignal | undefined,
): Promise<ReadServerResourceOutput> {
  const row = await serverFor(context, input.server);
  await assertAllowed(context, () =>
    Promise.resolve(isListedResource(row, input.uri)),
  );
  await assertBudget(context);
  const patience = new Patience(signal);
  try {
    return await withServer(
      row,
      async ({ client, onStreamEnd }) => {
        const lost = new AbortController();
        onStreamEnd(() => lost.abort(new McpError("unreachable")));
        const result = await client.readResource(
          { uri: input.uri },
          {
            signal: AbortSignal.any([patience.signal, lost.signal]),
            timeout: MCP_TIMEOUTS.call,
          },
        );
        const content = await readResourceContents(
          result.contents as Parameters<typeof readResourceContents>[0],
          context,
        );
        return { outcome: "done" as const, ...content };
      },
      { signal },
    );
  } catch (error) {
    if (signal?.aborted) {
      return { outcome: "stopped" };
    }
    const mapped =
      error instanceof ProtocolError ? error : serverError(error, row);
    if (
      mapped instanceof McpSignInError ||
      mapped instanceof McpClientNeededError
    ) {
      await recordServerError(row.id, mapped);
      return { outcome: "needs-sign-in", notes: [SIGN_IN_NOTE] };
    }
    if (mapped instanceof ProtocolError) {
      return {
        outcome: "failed",
        text: `The server refused: ${cut(mapped.message, 1000) ?? "no reason given"}`,
      };
    }
    return { outcome: "failed", text: mapped.message };
  } finally {
    patience.end();
  }
}

// --- The user's side -----------------------------------------------------------

export interface WaitingCall {
  toolCallId: string;
  server: { name: string; host: string };
  percent: number | null;
  requests: ServerRequest[];
}

/** The chat's calls in progress, for its owner's screen. */
export async function waitingCalls(
  userId: string,
  chatId: string,
): Promise<WaitingCall[]> {
  const rows = await db
    .select({
      toolCallId: mcpCall.toolCallId,
      percent: mcpCall.percent,
      requests: mcpCall.requests,
      name: mcpServer.name,
      url: mcpServer.url,
    })
    .from(mcpCall)
    .innerJoin(mcpServer, eq(mcpServer.id, mcpCall.serverId))
    .where(and(eq(mcpCall.userId, userId), eq(mcpCall.chatId, chatId)))
    .orderBy(mcpCall.createdAt);
  return rows.map(({ name, url, requests, ...call }) => ({
    ...call,
    server: { name, host: displayAddress(url) },
    requests: requests as ServerRequest[],
  }));
}

export type AnswerRefusal = "gone" | "invalid";

/** What the server gets, or null when the answer does not fit its form. */
function answerTo(
  asked: ServerRequest,
  input: { action: "accept" | "decline"; content: Record<string, unknown> },
): RequestAnswer | null {
  if (input.action === "decline") {
    return { action: "decline" };
  }
  if (asked.kind === "url") {
    return { action: "accept" };
  }
  const content = acceptedContent(asked.fields, input.content);
  return content ? { action: "accept", content } : null;
}

/** The user's answer to one of a server's requests. Checked, then sealed. */
export async function answerRequest(
  userId: string,
  input: {
    toolCallId: string;
    key: string;
    action: "accept" | "decline";
    content: Record<string, unknown>;
  },
): Promise<AnswerRefusal | null> {
  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(mcpCall)
      .where(byCall({ userId, toolCallId: input.toolCallId }))
      .for("update");
    const requests = (row?.requests ?? []) as ServerRequest[];
    const asked = requests.find((entry) => entry.key === input.key);
    if (!(row && asked)) {
      return "gone" as const;
    }
    const answer = answerTo(asked, input);
    if (!answer) {
      return "invalid" as const;
    }
    const left = requests.filter((entry) => entry.key !== input.key);
    await tx
      .update(mcpCall)
      .set({
        requests: left,
        sealedAnswers: seal(
          { ...readAnswers(row), [input.key]: answer },
          ownerOf(row.toolCallId, "answers"),
        ),
      })
      .where(eq(mcpCall.toolCallId, row.toolCallId));
    return left.length === 0 ? ("complete" as const) : null;
  });
  if (result === "complete") {
    // Not waited for: with an older server there is no hook to find.
    wakeRun(input.toolCallId).catch(() => undefined);
    return null;
  }
  return result;
}

/**
 * Wake the run that waits. It may not wait yet (it registers its hook a
 * moment after the questions are stored), or never will (an older server's
 * step polls); it also looks for itself now and then.
 */
async function wakeRun(toolCallId: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await resumeHook(inputHookToken(toolCallId), null);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

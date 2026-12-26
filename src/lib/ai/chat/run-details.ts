import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  ChatRunDetails,
  RunErrorStep,
  RunEventStep,
  RunModelStep,
  RunStep,
  RunStepStatus,
  RunToolPayload,
  RunToolStep,
  RunTurn,
} from "@/components/ui/run-inspector";
import { db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import {
  message,
  modelCall,
  run,
  toolCall,
  toolCharge,
} from "@/db/schema/chat";
import { transcription } from "@/db/schema/transcription";
import type { Locale } from "@/i18n/config";
import { getServerTranslator } from "@/i18n/server";
import { TRANSCRIPTION_MODEL_ID } from "@/lib/ai/limits";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { describeOperation } from "@/lib/ai/tools/tool-prices";
import { chatErrorText } from "@/lib/chat-ui/errors";
import { MEMORY_PART_TYPE } from "@/lib/memory/snapshot";
import { findOwnedChat } from "./chat-store";
import type { ChatErrorInfo } from "./types";

/*
 * What happened behind a whole chat, for the run inspector: every turn of
 * every version, with its model calls, tool calls (the ones that never ran
 * included), paid requests, transcribed recordings and errors.
 *
 * It holds conversation content (what the user wrote, tool inputs and
 * outputs). Two callers only: an admin's own chats
 * (`/api/chats/[chatId]/runs`), and another user's through
 * `src/lib/admin/chats.ts`, which records the access first. Both pass the
 * chat's owner; a chat that is not theirs is null, like a missing one.
 *
 * A tool call's input and output can be large, so the list says only what
 * the call was about (`target`); `getChatToolPayload` loads one call's.
 */

const NANO_USD_PER_USD = 1_000_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How much of the user's message names its turn. */
const PROMPT_CHARS = 200;
const TARGET_CHARS = 200;

type RunRow = typeof run.$inferSelect;
type ModelCallRow = typeof modelCall.$inferSelect;
type ChatTranslator = ReturnType<typeof getServerTranslator<"chat">>;

function usd(nano: number | null): number | null {
  return nano === null ? null : nano / NANO_USD_PER_USD;
}

// --- Loading ------------------------------------------------------------------

/** What a call was about, without its whole input. */
const toolTarget = sql<string | null>`left(case
  when ${toolCall.toolName} = 'callServerTool'
    then concat_ws(' · ', ${toolCall.input} ->> 'server', ${toolCall.input} ->> 'tool')
  when ${toolCall.toolName} = 'readServerResource'
    then concat_ws(' · ', ${toolCall.input} ->> 'server', ${toolCall.input} ->> 'uri')
  when ${toolCall.toolName} = 'COMPOSIO_MULTI_EXECUTE_TOOL'
    then (select string_agg(slug #>> '{}', ', ')
      from jsonb_path_query(${toolCall.input}, '$.tools[*].tool_slug') as slug)
  when ${toolCall.toolName} = 'COMPOSIO_SEARCH_TOOLS'
    then (select string_agg(wanted #>> '{}', ', ')
      from jsonb_path_query(${toolCall.input}, '$.queries[*].use_case') as wanted)
  when ${toolCall.toolName} = 'COMPOSIO_GET_TOOL_SCHEMAS'
    then (select string_agg(slug #>> '{}', ', ')
      from jsonb_path_query(${toolCall.input}, '$.tool_slugs[*]') as slug)
  when ${toolCall.toolName} = 'COMPOSIO_MANAGE_CONNECTIONS'
    then (select string_agg(app #>> '{}', ', ')
      from jsonb_path_query(${toolCall.input}, '$.toolkits[*]') as app)
  when ${toolCall.toolName} = 'COMPOSIO_REMOTE_WORKBENCH'
    then ${toolCall.input} ->> 'code_to_execute'
  when ${toolCall.toolName} = 'COMPOSIO_REMOTE_BASH_TOOL'
    then ${toolCall.input} ->> 'command'
  when ${toolCall.toolName} = 'saveFile' then ${toolCall.input} ->> 'name'
  else coalesce(${toolCall.input} ->> 'query', ${toolCall.input} ->> 'url')
end, ${sql.raw(String(TARGET_CHARS))})`;

/**
 * How a call that reached outside ended, as its output says: the step itself
 * succeeds when a user's server fails, or when nobody knows whether an app's
 * action ran (`multi-execute-effect.ts`).
 */
const reportedOutcome = sql<string | null>`case
  when ${toolCall.toolName} in ('callServerTool', 'readServerResource',
    'COMPOSIO_MULTI_EXECUTE_TOOL', 'COMPOSIO_REMOTE_WORKBENCH',
    'COMPOSIO_REMOTE_BASH_TOOL')
    then ${toolCall.output} ->> 'outcome'
end`;

/** Actions of a batch that failed (as `multiExecuteOutcome` reads it). */
const failedActions = sql<string | null>`case
  when ${toolCall.toolName} <> 'COMPOSIO_MULTI_EXECUTE_TOOL' then null
  when jsonb_typeof(${toolCall.output} -> 'error_count') = 'number'
    then ${toolCall.output} ->> 'error_count'
  else (select count(*)::text from jsonb_path_query(${toolCall.output},
    '$.results[*].error') as error
    where error not in ('null'::jsonb, '""'::jsonb))
end`;

function loadToolCalls(runIds: string[]) {
  return db
    .select({
      id: toolCall.id,
      runId: toolCall.runId,
      messageId: toolCall.messageId,
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      status: toolCall.status,
      approval: toolCall.approval,
      attempts: toolCall.attempts,
      error: toolCall.error,
      durationMs: toolCall.durationMs,
      startedAt: toolCall.startedAt,
      finishedAt: toolCall.finishedAt,
      createdAt: toolCall.createdAt,
      target: toolTarget,
      outcome: reportedOutcome,
      failedActions,
    })
    .from(toolCall)
    .where(inArray(toolCall.runId, runIds))
    .orderBy(asc(toolCall.createdAt), asc(toolCall.id));
}

function loadCharges(runIds: string[]) {
  return db
    .select({
      id: toolCharge.id,
      runId: toolCharge.runId,
      chargeKey: toolCharge.chargeKey,
      operation: toolCharge.operation,
      units: toolCharge.units,
      costNanoUsd: toolCharge.costNanoUsd,
      createdAt: toolCharge.createdAt,
    })
    .from(toolCharge)
    .where(inArray(toolCharge.runId, runIds))
    .orderBy(asc(toolCharge.createdAt), asc(toolCharge.id));
}

/** The messages the turns belong to: what was asked, how the answer stands. */
function loadMessages(chatId: string, ids: string[]) {
  return db
    .select({
      id: message.id,
      status: message.status,
      prompt: sql<string | null>`case when ${message.role} = 'user' then left((
        select string_agg(part ->> 'text', ' ')
        from jsonb_array_elements(${message.parts}) as part
        where part ->> 'type' = 'text'
      ), ${sql.raw(String(PROMPT_CHARS))}) end`,
      // That it was there, never what it says: no admin surface shows it.
      memory: sql<boolean>`case when ${message.role} = 'user'
        then ${message.parts} @> ${JSON.stringify([
          { type: MEMORY_PART_TYPE },
        ])}::jsonb else false end`,
    })
    .from(message)
    .where(and(eq(message.chatId, chatId), inArray(message.id, ids)));
}

interface PartOutline {
  type: string | null;
  id: string | null;
  /** The user's answer to its approval request. */
  approved: boolean | null;
}

/**
 * The order of an answer's parts, without their content: where its calls
 * that never ran belong, and what the user said to them.
 */
function loadOutlines(ids: string[]) {
  return db
    .select({
      id: message.id,
      parts: sql<PartOutline[] | null>`(
        select jsonb_agg(jsonb_build_object(
          'type', part ->> 'type',
          'id', part ->> 'toolCallId',
          'approved', part #> '{approval,approved}'
        ) order by position)
        from jsonb_array_elements(${message.parts})
          with ordinality as listed(part, position)
      )`,
    })
    .from(message)
    .where(inArray(message.id, ids));
}

/** Recordings transcribed for the user's messages. They have no run. */
function loadTranscriptions(userId: string, messageIds: string[]) {
  return db
    .select({
      id: transcription.id,
      messageId: attachment.messageId,
      status: transcription.status,
      error: transcription.error,
      call: modelCall,
    })
    .from(attachment)
    .innerJoin(transcription, eq(transcription.attachmentId, attachment.id))
    .leftJoin(
      modelCall,
      eq(modelCall.callKey, sql`'transcription:' || ${transcription.id}`),
    )
    .where(
      and(
        eq(attachment.userId, userId),
        inArray(attachment.messageId, messageIds),
      ),
    )
    .orderBy(asc(transcription.createdAt));
}

type ToolRow = Awaited<ReturnType<typeof loadToolCalls>>[number];
type ChargeRow = Awaited<ReturnType<typeof loadCharges>>[number];
type MessageFacts = Awaited<ReturnType<typeof loadMessages>>[number];
type TranscriptionRow = Awaited<ReturnType<typeof loadTranscriptions>>[number];

// --- Steps --------------------------------------------------------------------

/**
 * The calls whose step ran again afterwards. Not every call that is not
 * `kept`: one whose step paused for an approval is not flagged either.
 */
function repeatedCalls(calls: ModelCallRow[]): Set<string> {
  // The one the run kept, else the last.
  const used = new Map<string, ModelCallRow>();
  for (const call of calls) {
    const step = `${call.runId}:${call.stepId}`;
    if (!used.get(step)?.kept) {
      used.set(step, call);
    }
  }
  return new Set(
    calls
      .filter(
        (call) => used.get(`${call.runId}:${call.stepId}`)?.id !== call.id,
      )
      .map((call) => call.id),
  );
}

/** The title may be written a little after the answer is done. */
const LEFTOVER_MS = 2 * 60 * 1000;

function modelStepStatus(
  call: ModelCallRow,
  { repeated, over }: { repeated: boolean; over: boolean },
): RunStepStatus {
  if (call.status === "started") {
    // Its process died: nothing will ever finish it.
    return over && Date.now() - call.startedAt.getTime() > LEFTOVER_MS
      ? "interrupted"
      : "running";
  }
  if (call.status === "interrupted") {
    return "interrupted";
  }
  if (repeated) {
    return "retried";
  }
  return call.finishReason === "error" ? "error" : "success";
}

function modelStep(
  call: ModelCallRow,
  offsetMs?: number,
  state = { repeated: false, over: false },
): RunModelStep {
  const step: RunModelStep = {
    type: "model",
    id: call.id,
    model: call.servedModelId,
    status: modelStepStatus(call, state),
    attempt: call.attempt,
    offsetMs,
    durationMs: call.latencyMs ?? undefined,
    cost: usd(call.costNanoUsd),
  };
  if (call.purpose === "transcription") {
    // Billed by length, not tokens.
    step.purpose = call.purpose;
    return step;
  }
  if (call.purpose === "title" || call.purpose === "compaction") {
    step.purpose = call.purpose;
  }
  step.inputTokens = call.inputNoCacheTokens;
  step.cacheReadTokens = call.cacheReadTokens;
  step.cacheWriteTokens = call.cacheWriteTokens;
  step.outputTokens = call.outputTokens;
  if (step.status === "interrupted") {
    // Input counts arrive when the response starts; output never did.
    step.usage = call.totalTokens > 0 ? "partial" : "unknown";
  }
  step.timeToFirstTokenMs = call.timeToFirstTokenMs ?? undefined;
  step.reasoningTokens = call.reasoningTokens ?? undefined;
  step.finishReason = call.finishReason ?? undefined;
  step.requestId =
    call.providerRequestId ?? call.providerResponseId ?? undefined;
  return step;
}

function transcriptionStep(
  row: TranscriptionRow,
  t: ChatTranslator,
): RunModelStep {
  // It ran before the turn: no place on the turn's time line.
  const step: RunModelStep = row.call
    ? modelStep(row.call)
    : {
        type: "model",
        id: row.id,
        model: TRANSCRIPTION_MODEL_ID,
        purpose: "transcription",
        status: "running",
      };
  if (row.status === "failed") {
    step.status = "error";
    step.error = t("trace.transcriptionFailed", {
      reason: row.error ?? "unavailable",
    });
  }
  return step;
}

/** What is known of a call besides its row. */
interface CallContext {
  offsetMs: number;
  /** Its answer no longer waits for the user. */
  settled: boolean;
  /** The run its row is from has ended. */
  over: boolean;
  /** Another run continued the answer after that one. */
  continued: boolean;
  /** The user's answer to its approval request, if they gave one. */
  approved: boolean | null;
  costNanoUsd: number;
  t: ChatTranslator;
}

type ToolState = Pick<RunToolStep, "status" | "note" | "error">;

/** A call whose step went through: what it says came of it. */
function finishedState(call: ToolRow, t: ChatTranslator): ToolState {
  if (call.outcome !== null && call.outcome !== "done") {
    return {
      status: "error",
      error: t("trace.outcome", { outcome: call.outcome }),
    };
  }
  const failed = Number(call.failedActions ?? 0);
  return failed > 0
    ? { status: "error", error: t("trace.actionsFailed", { count: failed }) }
    : { status: "success" };
}

/** A request still open in its row (which keeps what the asking run knew). */
function askedState(context: CallContext): ToolState {
  const { t } = context;
  // A run that goes on after it means the user answered.
  if (!(context.settled || context.continued)) {
    return { status: "waiting", note: t("trace.awaitingApproval") };
  }
  if (context.approved === false) {
    return { status: "skipped", note: t("trace.denied") };
  }
  return {
    status: "skipped",
    note:
      context.approved || context.continued
        ? t("trace.notRun")
        : t("trace.unanswered"),
  };
}

function toolState(call: ToolRow, context: CallContext): ToolState {
  const { t } = context;
  switch (call.status) {
    case "running":
      return { status: context.over ? "interrupted" : "running" };
    case "failed":
      return { status: "error", error: call.error ?? undefined };
    case "succeeded":
      return finishedState(call, t);
    case "awaiting-approval":
      return askedState(context);
    case "awaiting-input":
      return context.settled
        ? { status: "skipped", note: t("trace.unanswered") }
        : { status: "waiting", note: t("trace.awaitingInput") };
    case "denied":
      return { status: "skipped", note: t("trace.denied") };
    case "unanswered":
      return { status: "skipped", note: t("trace.unanswered") };
    default:
      return { status: "skipped", note: t("trace.notRun") };
  }
}

/** A call to a user's server takes several steps; its row times the last. */
function toolDuration(call: ToolRow): number | undefined {
  return call.toolName === "callServerTool" && call.startedAt && call.finishedAt
    ? Math.max(0, call.finishedAt.getTime() - call.startedAt.getTime())
    : (call.durationMs ?? undefined);
}

function toolStep(call: ToolRow, context: CallContext): RunToolStep {
  return {
    type: "tool",
    id: call.id,
    name: call.toolName,
    ...toolState(call, context),
    target: call.target?.trim() || undefined,
    approved: call.approval === "approved" || undefined,
    attempt: Math.max(1, call.attempts),
    offsetMs: context.offsetMs,
    durationMs: toolDuration(call),
    cost: context.costNanoUsd > 0 ? usd(context.costNanoUsd) : undefined,
    payload: "lazy",
  };
}

function errorStep(
  row: RunRow,
  offsetMs: number,
  t: ChatTranslator,
): RunErrorStep | null {
  const error = row.error as (ChatErrorInfo & { detail?: string }) | null;
  if (!error) {
    return null;
  }
  return {
    type: "error",
    id: `${row.id}:error`,
    model: row.requestedModelId,
    status: "error",
    offsetMs,
    // The kind's sentence in the viewer's language (the stored `message`
    // is the English one), and what the provider said.
    error: error.kind ? chatErrorText(t, error) : error.message,
    errorDetail: error.detail || undefined,
  };
}

// --- Turns --------------------------------------------------------------------

/**
 * The runs that made one turn: an answer's run, and those that continued it
 * after an approval or an answered question. "Compact now" names the answer
 * it summarizes up to, but is a turn of its own.
 */
function groupTurns(runs: RunRow[]): [RunRow, ...RunRow[]][] {
  const turns = new Map<string, [RunRow, ...RunRow[]]>();
  for (const row of runs) {
    const key = row.trigger === "compact" ? row.id : row.assistantMessageId;
    const turn = turns.get(key);
    if (turn) {
      turn.push(row);
    } else {
      turns.set(key, [row]);
    }
  }
  return [...turns.values()];
}

function runLength(row: RunRow): number {
  return (
    row.durationMs ??
    Math.max(
      0,
      (row.finishedAt ?? new Date()).getTime() - row.startedAt.getTime(),
    )
  );
}

/** Milliseconds into the turn, and which of its runs that is in. */
interface Moment {
  run: number;
  offsetMs: number;
}

/**
 * Times on the turn's own clock: the wait for the user between two of its
 * runs is left out. A time outside its run counts as the run's start or end:
 * a call starts just before its run's row exists, and rows are written just
 * after it ended (or, for connected apps' charges, whenever the provider's
 * log is read).
 */
function clockOf(runs: RunRow[]) {
  const known = new Map<
    string,
    { index: number; row: RunRow; before: number }
  >();
  let before = 0;
  for (const [index, row] of runs.entries()) {
    known.set(row.id, { index, row, before });
    before += runLength(row);
  }
  return (runId: string | null, at: Date | number): Moment => {
    const found = runId === null ? undefined : known.get(runId);
    if (!found) {
      return { run: 0, offsetMs: 0 };
    }
    const { row, index } = found;
    const into = Number(at) - row.startedAt.getTime();
    return {
      run: index,
      offsetMs: found.before + Math.min(Math.max(0, into), runLength(row)),
    };
  };
}

type Clock = ReturnType<typeof clockOf>;

/**
 * The model call each tool call came from: an answer's parts are divided by
 * the model's steps, one kept call each. (A step a continuation started with
 * nothing in it is not one.)
 */
function producers(
  parts: readonly PartOutline[],
  calls: ModelCallRow[],
): Map<string, ModelCallRow> {
  const found = new Map<string, ModelCallRow>();
  let step = -1;
  let empty = true;
  for (const part of parts) {
    if (part.type === "step-start") {
      empty = true;
      continue;
    }
    if (empty) {
      empty = false;
      step++;
    }
    const call = calls[step];
    if (part.id !== null && call) {
      found.set(part.id, call);
    }
  }
  return found;
}

/** The tool call a charge paid for; null for connected apps' calls. */
function chargedCall(charge: ChargeRow): string | null {
  const prefix = `${charge.runId}:`;
  return charge.chargeKey.startsWith(prefix)
    ? (charge.chargeKey.slice(prefix.length).split(":")[0] ?? null)
    : null;
}

/** Connected apps' calls, charged from the provider's log: one per kind. */
function requestSteps(charges: ChargeRow[], clock: Clock): Placed[] {
  const steps = new Map<
    string,
    { step: RunEventStep; at: Moment; nano: number }
  >();
  for (const charge of charges) {
    const known = steps.get(charge.operation);
    if (known) {
      known.step.units = (known.step.units ?? 0) + charge.units;
      known.nano += charge.costNanoUsd;
      continue;
    }
    const { label, unit } = describeOperation(charge.operation);
    const at = clock(charge.runId, charge.createdAt);
    steps.set(charge.operation, {
      at,
      nano: charge.costNanoUsd,
      step: {
        type: "event",
        id: charge.id,
        event: "requests",
        status: "success",
        name: label,
        unit,
        units: charge.units,
        offsetMs: at.offsetMs,
      },
    });
  }
  return [...steps.values()].map(({ step, at, nano }) => ({
    at,
    step: { ...step, cost: usd(nano) },
  }));
}

/** A step and where it goes. */
interface Placed {
  at: Moment;
  step: RunStep;
}

/** One tool call: every run that saw it has a row. */
interface CallRows {
  /** The run that asked for it. */
  first: ToolRow;
  /** The run that ended it. */
  last: ToolRow;
}

/** Each tool call once: the run that continued the answer has the last word. */
function toolCallsOf(rows: ToolRow[], runs: RunRow[]): CallRows[] {
  const order = new Map(runs.map((row, index) => [row.id, index]));
  const calls = new Map<string, CallRows>();
  for (const row of [...rows].sort(
    (a, b) => (order.get(a.runId) ?? 0) - (order.get(b.runId) ?? 0),
  )) {
    const known = calls.get(row.toolCallId);
    calls.set(row.toolCallId, { first: known?.first ?? row, last: row });
  }
  return [...calls.values()];
}

/** When a call was made: as it started, or if it never did, once asked for. */
function momentOf(
  { first, last }: CallRows,
  producer: ModelCallRow | undefined,
  clock: Clock,
): Moment {
  if (last.startedAt) {
    return clock(last.runId, last.startedAt);
  }
  return producer?.runId === first.runId
    ? clock(
        producer.runId,
        producer.startedAt.getTime() + (producer.latencyMs ?? 0),
      )
    : clock(first.runId, first.createdAt);
}

function toolSteps(
  runs: RunRow[],
  rows: TurnRows,
  clock: Clock,
  repeated: ReadonlySet<string>,
  t: ChatTranslator,
): Placed[] {
  const status = new Map(runs.map((row) => [row.id, row.status]));
  const settled =
    !runs.some((row) => row.status === "running") &&
    rows.answer?.status !== "awaiting-approval" &&
    rows.answer?.status !== "awaiting-input";
  const costs = new Map<string, number>();
  for (const charge of rows.charges) {
    const id = chargedCall(charge);
    if (id !== null) {
      costs.set(id, (costs.get(id) ?? 0) + charge.costNanoUsd);
    }
  }
  const producerOf = producers(
    rows.outline,
    rows.calls.filter(
      (call) => call.purpose === "chat" && !repeated.has(call.id),
    ),
  );
  const answers = new Map(rows.outline.map((part) => [part.id, part.approved]));
  return toolCallsOf(rows.tools, runs).map((call) => {
    const { last } = call;
    const at = momentOf(call, producerOf.get(last.toolCallId), clock);
    return {
      at,
      step: toolStep(last, {
        offsetMs: at.offsetMs,
        settled,
        over: status.get(last.runId) !== "running",
        continued: runs.at(-1)?.id !== last.runId,
        approved: answers.get(last.toolCallId) ?? null,
        costNanoUsd: costs.get(last.toolCallId) ?? 0,
        t,
      }),
    };
  });
}

interface TurnRows {
  calls: ModelCallRow[];
  tools: ToolRow[];
  charges: ChargeRow[];
  transcriptions: TranscriptionRow[];
  prompt: MessageFacts | undefined;
  answer: MessageFacts | undefined;
  /** The answer's parts in order; empty when every call ran. */
  outline: readonly PartOutline[];
  /** An earlier turn answered the same message (this is another version). */
  again: boolean;
}

function turnOf(
  runs: [RunRow, ...RunRow[]],
  rows: TurnRows,
  t: ChatTranslator,
): RunTurn {
  const [first] = runs;
  const last = runs.at(-1) ?? first;
  const clock = clockOf(runs);
  const running = runs.some((row) => row.status === "running");
  const status = new Map(runs.map((row) => [row.id, row.status]));
  const repeated = repeatedCalls(rows.calls);
  const placed: Placed[] = [
    ...rows.calls.map((call) => {
      const at = clock(call.runId, call.startedAt);
      return {
        at,
        step: modelStep(call, at.offsetMs, {
          repeated: repeated.has(call.id),
          over: status.get(call.runId ?? "") !== "running",
        }),
      };
    }),
    ...toolSteps(runs, rows, clock, repeated, t),
    ...requestSteps(
      rows.charges.filter((charge) => chargedCall(charge) === null),
      clock,
    ),
    ...runs.flatMap((row) => {
      const at = clock(row.id, row.finishedAt ?? row.startedAt);
      const step = errorStep(row, at.offsetMs, t);
      return step ? [{ at, step }] : [];
    }),
  ];
  // By run first: one run's end and the next one's start are the same moment.
  const steps = placed
    .sort((a, b) => a.at.run - b.at.run || a.at.offsetMs - b.at.offsetMs)
    .map(({ step }) => step);
  // What came with the message, before the first call.
  if (rows.prompt?.memory && !rows.again) {
    steps.unshift({
      type: "event",
      id: `${first.id}:memory`,
      event: "memory",
      status: "success",
    });
  }
  steps.unshift(...rows.transcriptions.map((row) => transcriptionStep(row, t)));

  const calls = [
    ...rows.calls,
    ...rows.transcriptions.flatMap((row) => row.call ?? []),
  ];
  const unpriced = calls.filter((call) => call.costNanoUsd === null).length;
  const nano =
    calls.reduce((sum, call) => sum + (call.costNanoUsd ?? 0), 0) +
    rows.charges.reduce((sum, charge) => sum + charge.costNanoUsd, 0);
  const model = rows.calls
    .filter((call) => call.purpose === "chat")
    .at(-1)?.servedModelId;
  return {
    id: first.id,
    prompt: rows.prompt?.prompt?.trim() || undefined,
    startedAt: first.startedAt.toISOString(),
    trigger: first.trigger,
    effort: last.effort,
    bypass: last.permissionMode === "bypass",
    model,
    requestedModel:
      last.requestedModelId === model ? undefined : last.requestedModelId,
    durationMs: running
      ? undefined
      : runs.reduce((sum, row) => sum + runLength(row), 0),
    totalTokens: calls.reduce((sum, call) => sum + call.totalTokens, 0),
    cost: unpriced > 0 && nano === 0 ? null : usd(nano),
    currency: "USD",
    unpricedCalls: unpriced || undefined,
    interruptedCalls:
      steps.filter(
        (step) => step.type === "model" && step.status === "interrupted",
      ).length || undefined,
    steps,
  };
}

function byRun<Row extends { runId: string | null }>(rows: Row[]) {
  const groups = Map.groupBy(rows, (row) => row.runId);
  return (runs: RunRow[]) => runs.flatMap((row) => groups.get(row.id) ?? []);
}

/**
 * Every turn of one chat of `userId`, all versions, oldest first. Null when
 * the chat is not theirs (or does not exist).
 */
export async function getChatRunDetails(
  userId: string,
  chatId: string,
  /** The language of the statuses and errors in it. */
  locale: Locale,
): Promise<ChatRunDetails | null> {
  const owned = UUID.test(chatId)
    ? await findOwnedChat(userId, chatId.toLowerCase())
    : null;
  if (!owned) {
    return null;
  }
  const runs = await db
    .select()
    .from(run)
    .where(and(eq(run.chatId, owned.id), eq(run.userId, userId)))
    .orderBy(asc(run.startedAt), asc(run.id));
  if (runs.length === 0) {
    return { turns: [] };
  }
  const runIds = runs.map((row) => row.id);
  const promptIds = [
    ...new Set(runs.flatMap((row) => row.userMessageId ?? [])),
  ];
  const [calls, tools, charges, messages, transcriptions] = await Promise.all([
    db
      .select()
      .from(modelCall)
      .where(inArray(modelCall.runId, runIds))
      .orderBy(asc(modelCall.startedAt), asc(modelCall.id)),
    loadToolCalls(runIds),
    loadCharges(runIds),
    loadMessages(owned.id, [
      ...new Set([...promptIds, ...runs.map((row) => row.assistantMessageId)]),
    ]),
    promptIds.length > 0 ? loadTranscriptions(userId, promptIds) : [],
  ]);
  // Only calls that never ran need their answer read: the rest have times.
  const passedOver = new Set(
    tools.filter((row) => row.startedAt === null).map((row) => row.messageId),
  );
  const outlines =
    passedOver.size > 0 ? await loadOutlines([...passedOver]) : [];
  const outlineOf = new Map(outlines.map((row) => [row.id, row.parts ?? []]));
  const t = getServerTranslator(locale, "chat");
  const callsOf = byRun(calls);
  const toolsOf = byRun(tools);
  const chargesOf = byRun(charges);
  const messageOf = new Map(messages.map((row) => [row.id, row]));
  const answered = new Set<string>();
  const turns = groupTurns(runs).map((turn) => {
    const promptId = turn[0].userMessageId;
    const again = promptId !== null && answered.has(promptId);
    if (promptId !== null) {
      answered.add(promptId);
    }
    return turnOf(
      turn,
      {
        calls: callsOf(turn),
        tools: toolsOf(turn),
        charges: chargesOf(turn),
        // Paid for once, however many versions the answer has.
        transcriptions: again
          ? []
          : transcriptions.filter((row) => row.messageId === promptId),
        prompt: promptId === null ? undefined : messageOf.get(promptId),
        answer: messageOf.get(turn[0].assistantMessageId),
        outline: outlineOf.get(turn[0].assistantMessageId) ?? [],
        again,
      },
      t,
    );
  });
  return { turns };
}

// --- One call's input and output ------------------------------------------------

interface LooseToolPart {
  toolCallId?: string;
  input?: unknown;
  output?: unknown;
}

/**
 * The input and output of one tool call (`tool_call.id`) of one chat of
 * `userId`. Null when it is not in that chat.
 */
export async function getChatToolPayload(
  userId: string,
  chatId: string,
  callId: string,
): Promise<RunToolPayload | null> {
  if (!(UUID.test(chatId) && UUID.test(callId))) {
    return null;
  }
  const [row] = await db
    .select({
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      input: toolCall.input,
      output: toolCall.output,
      parts: sql<LooseToolPart[] | null>`case
        when ${toolCall.toolName} = ${ASK_USER_TOOL} then ${message.parts}
      end`,
    })
    .from(toolCall)
    .innerJoin(run, eq(run.id, toolCall.runId))
    .leftJoin(message, eq(message.id, toolCall.messageId))
    .where(
      and(
        eq(toolCall.id, callId.toLowerCase()),
        eq(run.chatId, chatId.toLowerCase()),
        eq(run.userId, userId),
      ),
    );
  if (!row) {
    return null;
  }
  // Questions and answers are kept in the message only, never in the row.
  const source =
    row.parts?.find((part) => part.toolCallId === row.toolCallId) ?? row;
  return {
    input: source.input ?? undefined,
    output: source.output ?? undefined,
  };
}

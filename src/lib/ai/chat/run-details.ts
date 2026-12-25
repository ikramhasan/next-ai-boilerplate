import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  ChatRunDetails,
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
  when ${toolCall.toolName} = 'saveFile' then ${toolCall.input} ->> 'name'
  else coalesce(${toolCall.input} ->> 'query', ${toolCall.input} ->> 'url')
end, ${sql.raw(String(TARGET_CHARS))})`;

/** How a call to a user's own server ended (the step itself succeeded). */
const serverOutcome = sql<string | null>`case
  when ${toolCall.toolName} in ('callServerTool', 'readServerResource')
    then ${toolCall.output} ->> 'outcome'
end`;

function loadToolCalls(runIds: string[]) {
  return db
    .select({
      id: toolCall.id,
      runId: toolCall.runId,
      toolCallId: toolCall.toolCallId,
      toolName: toolCall.toolName,
      status: toolCall.status,
      approval: toolCall.approval,
      attempts: toolCall.attempts,
      error: toolCall.error,
      durationMs: toolCall.durationMs,
      startedAt: toolCall.startedAt,
      createdAt: toolCall.createdAt,
      target: toolTarget,
      outcome: serverOutcome,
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
      memory: sql<boolean>`${message.parts} @> ${JSON.stringify([
        { type: MEMORY_PART_TYPE },
      ])}::jsonb`,
    })
    .from(message)
    .where(and(eq(message.chatId, chatId), inArray(message.id, ids)));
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
  const last = new Map(
    calls.map((call) => [`${call.runId}:${call.stepId}`, call.id]),
  );
  return new Set(
    calls
      .filter(
        (call) =>
          !call.kept && last.get(`${call.runId}:${call.stepId}`) !== call.id,
      )
      .map((call) => call.id),
  );
}

function modelStepStatus(call: ModelCallRow, repeated: boolean): RunStepStatus {
  if (call.status === "started") {
    return "running";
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
  repeated = false,
): RunModelStep {
  const step: RunModelStep = {
    type: "model",
    id: call.id,
    model: call.servedModelId,
    status: modelStepStatus(call, repeated),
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
  if (call.status === "interrupted") {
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

/**
 * How a tool call ended. `settled`: its message no longer waits, so a
 * request still open in the row was passed over (the row keeps the state of
 * the run that asked).
 */
function toolState(
  call: ToolRow,
  settled: boolean,
  t: ChatTranslator,
): Pick<RunToolStep, "status" | "note" | "error"> {
  switch (call.status) {
    case "running":
      return { status: "running" };
    case "failed":
      return { status: "error", error: call.error ?? undefined };
    case "succeeded":
      return call.outcome === null || call.outcome === "done"
        ? { status: "success" }
        : {
            status: "error",
            error: t("trace.outcome", { outcome: call.outcome }),
          };
    case "awaiting-approval":
      return settled
        ? { status: "skipped", note: t("trace.denied") }
        : { status: "waiting", note: t("trace.awaitingApproval") };
    case "awaiting-input":
      return settled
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

function toolStep(
  call: ToolRow,
  context: {
    offsetMs: number;
    settled: boolean;
    costNanoUsd: number;
    t: ChatTranslator;
  },
): RunToolStep {
  return {
    type: "tool",
    id: call.id,
    name: call.toolName,
    ...toolState(call, context.settled, context.t),
    target: call.target || undefined,
    approved: call.approval === "approved" || undefined,
    attempt: Math.max(1, call.attempts),
    offsetMs: context.offsetMs,
    durationMs: call.durationMs ?? undefined,
    cost: context.costNanoUsd > 0 ? usd(context.costNanoUsd) : undefined,
    payload: "lazy",
  };
}

function errorStep(
  row: RunRow,
  offsetMs: number,
  t: ChatTranslator,
): RunModelStep | null {
  const error = row.error as (ChatErrorInfo & { detail?: string }) | null;
  if (!error) {
    return null;
  }
  return {
    type: "model",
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

/**
 * Milliseconds into the turn's own working time: the wait for the user
 * between two of its runs is left out.
 */
function clockOf(runs: RunRow[]) {
  const starts = new Map<string, { at: number; before: number }>();
  let before = 0;
  for (const row of runs) {
    starts.set(row.id, { at: row.startedAt.getTime(), before });
    before += runLength(row);
  }
  return (runId: string | null, at: Date): number => {
    const start = runId === null ? undefined : starts.get(runId);
    return start ? start.before + Math.max(0, at.getTime() - start.at) : 0;
  };
}

/** The tool call a charge paid for; null for connected apps' calls. */
function chargedCall(charge: ChargeRow): string | null {
  const prefix = `${charge.runId}:`;
  return charge.chargeKey.startsWith(prefix)
    ? (charge.chargeKey.slice(prefix.length).split(":")[0] ?? null)
    : null;
}

/** Connected apps' calls, charged from the provider's log: one per kind. */
function requestSteps(
  charges: ChargeRow[],
  clock: ReturnType<typeof clockOf>,
): RunEventStep[] {
  const steps = new Map<string, RunEventStep & { nano: number }>();
  for (const charge of charges) {
    const step = steps.get(charge.operation);
    if (step) {
      step.units = (step.units ?? 0) + charge.units;
      step.nano += charge.costNanoUsd;
      continue;
    }
    const { label, unit } = describeOperation(charge.operation);
    steps.set(charge.operation, {
      type: "event",
      id: charge.id,
      event: "requests",
      status: "success",
      name: label,
      unit,
      units: charge.units,
      offsetMs: clock(charge.runId, charge.createdAt),
      nano: charge.costNanoUsd,
    });
  }
  return [...steps.values()].map(({ nano, ...step }) => ({
    ...step,
    cost: usd(nano),
  }));
}

/** One step per tool call: the run that continued the answer has the last word. */
function lastToolRows(rows: ToolRow[], runs: RunRow[]): ToolRow[] {
  const order = new Map(runs.map((row, index) => [row.id, index]));
  const last = new Map<string, ToolRow>();
  for (const row of [...rows].sort(
    (a, b) => (order.get(a.runId) ?? 0) - (order.get(b.runId) ?? 0),
  )) {
    last.set(row.toolCallId, row);
  }
  return [...last.values()];
}

interface TurnRows {
  calls: ModelCallRow[];
  tools: ToolRow[];
  charges: ChargeRow[];
  transcriptions: TranscriptionRow[];
  prompt: MessageFacts | undefined;
  answer: MessageFacts | undefined;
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
  const settled =
    !running &&
    rows.answer?.status !== "awaiting-approval" &&
    rows.answer?.status !== "awaiting-input";
  const repeated = repeatedCalls(rows.calls);
  const costs = new Map<string, number>();
  for (const charge of rows.charges) {
    const id = chargedCall(charge);
    if (id !== null) {
      costs.set(id, (costs.get(id) ?? 0) + charge.costNanoUsd);
    }
  }
  const steps: RunStep[] = [
    ...rows.calls.map((call) =>
      modelStep(call, clock(call.runId, call.startedAt), repeated.has(call.id)),
    ),
    ...lastToolRows(rows.tools, runs).map((call) =>
      toolStep(call, {
        offsetMs: clock(call.runId, call.startedAt ?? call.createdAt),
        settled,
        costNanoUsd: costs.get(call.toolCallId) ?? 0,
        t,
      }),
    ),
    ...requestSteps(
      rows.charges.filter((charge) => chargedCall(charge) === null),
      clock,
    ),
    ...runs.flatMap(
      (row) =>
        errorStep(row, clock(row.id, row.finishedAt ?? row.startedAt), t) ?? [],
    ),
  ].sort((a, b) => (a.offsetMs ?? 0) - (b.offsetMs ?? 0));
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
      calls.filter((call) => call.status === "interrupted").length || undefined,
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

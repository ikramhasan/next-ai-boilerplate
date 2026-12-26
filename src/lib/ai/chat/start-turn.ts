import { log } from "@/lib/log";
import "server-only";
import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { and, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { getRun, type Run, resumeHook, start } from "workflow/api";
import { HookConflictError, WorkflowRunNotFoundError } from "workflow/errors";
import { z } from "zod";
import { db } from "@/db/client";
import { chat, message, run, toolCall, turnStart } from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import { env } from "@/env";
import { isUserBanned, readAppSettings } from "@/lib/admin/enforcement";
import {
  MAX_REQUEST_BODY_BYTES,
  MAX_STEPS_PER_RUN,
  PROMPT_CACHE_WARM_MS,
  TURN_RATE_LIMIT,
} from "@/lib/ai/limits";
import {
  DEFAULT_MODEL_ID,
  type Effort,
  type ModelId,
  parseModelSelection,
  TITLE_MODEL_ID,
} from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { reportMessage, reportRefusal } from "@/lib/analytics/chat";
import {
  MAX_CONVERSATION_ATTACHMENT_BYTES,
  MAX_CONVERSATION_PDF_PAGES,
} from "@/lib/attachments/limits";
import {
  conversationAttachmentTotals,
  linkAttachmentsToMessage,
  verifyAttachmentsOwned,
} from "@/lib/attachments/model";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import type { SessionUser } from "@/lib/auth/session";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { connectionsEnabled } from "@/lib/connections/config";
import { getToolPermissionMode } from "@/lib/connections/permission";
import type { ToolPermissionMode } from "@/lib/connections/types";
import { getCreditBalance } from "@/lib/credits/balance";
import { mcpServersEnabled } from "@/lib/mcp/config";
import { hasEnabledServer } from "@/lib/mcp/store";
import {
  lastMemorySnapshot,
  type MemoryPart,
  memoryPartToAttach,
} from "@/lib/memory/snapshot";
import { isMemoryEnabled, listMemories } from "@/lib/memory/store";
import { chatTurn } from "@/workflows/chat-turn";
import { applyApprovals } from "./approvals";
import {
  chatExists,
  claimTurnStart,
  countRuns,
  findMessage,
  findOwnedChat,
  messagePath,
  releaseTurnStart,
  toUIMessage,
} from "./chat-store";
import {
  afterCompaction,
  type CompactionBlock,
  compactionDue,
  type TurnCompaction,
} from "./compaction";
import { lastAnswerCallAt, latestCompaction } from "./compaction-store";
import { type ChatControl, chatHookToken } from "./control";
import { toModelHistory } from "./history";
import {
  BodyTooLargeError,
  chatErrorResponse,
  isRefusalReason,
  readJsonBody,
  runStreamResponse,
} from "./http";
import { type UsageSums, usageBaseOf } from "./metadata";
import type { ChatModelSpec } from "./model";
import { applyQuestionAnswers, readQuestionAnswers } from "./questions";
import { streamRun } from "./reconnect";
import {
  approvalMessageSchema,
  attachmentIdsInHistory,
  attachmentIdsOf,
  type ChatRequest,
  chatRequestSchema,
  readApprovalAnswers,
  type UserMessageInput,
  userMessageSchema,
} from "./request";
import {
  type ChatMessageMetadata,
  type ChatUIMessage,
  isFullUsage,
} from "./types";

/*
 * `POST /api/chat`: validate, enforce limits, work out what the turn is
 * from the database (never from history the client sent), start the durable
 * run, save the user's message, and stream the run back.
 */

type Chat = typeof chat.$inferSelect;

/** A new user message as stored: the client's parts, maybe a snapshot first. */
type NewUserMessage = Omit<UserMessageInput, "parts"> & {
  parts: (UserMessageInput["parts"][number] | MemoryPart)[];
};

/** What the turn is, resolved against the stored conversation. */
interface TurnPlan {
  /** `approval` / `answer`: continues a message that waited for the user. */
  trigger: "submit" | "regenerate" | "approval" | "answer";
  /** Parent of the assistant message (the user message it answers). */
  parentId: string | null;
  /** History for the model, ending with the user message or approvals. */
  history: ChatUIMessage[];
  /**
   * New user message to insert (submit only): the client's parts, with the
   * server's memory snapshot first when one is due (`withMemorySnapshot`).
   */
  userMessage: NewUserMessage | null;
  /** Existing assistant message to continue (approval and answer only). */
  continueFrom: ChatUIMessage | null;
  base: UsageSums | null;
  titleFrom: string | null;
  /**
   * The branch's latest summary (`compaction.ts`): the model reads it and
   * the history from its user message on. Null when it has none.
   */
  compaction: CompactionBlock | null;
  /** What this turn does about compaction (`withCompaction`). */
  compact: TurnCompaction | null;
}

/** A plan before `withCompaction` has looked at the branch. */
type PlannedTurn = Omit<TurnPlan, "compaction" | "compact">;

export class PlanError extends Error {
  constructor(readonly response: Response) {
    super("plan refused");
  }
}

export function refuse(...args: Parameters<typeof chatErrorResponse>): never {
  throw new PlanError(chatErrorResponse(...args));
}

function textOf(input: UserMessageInput): string {
  return input.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("\n")
    .trim();
}

/**
 * The history a new user message follows. Normally the branch on screen
 * (the selected leaf and its ancestors). An edit (`editOf`, one of the
 * chat's stored user messages) follows that message's ancestors instead,
 * so the new message becomes its sibling: a new branch beside the old one,
 * which stays as it was. Nothing stored is changed.
 */
async function submitPath(
  existing: Chat | null,
  editOf: string | undefined,
): ReturnType<typeof messagePath> {
  if (editOf === undefined) {
    return existing ? messagePath(existing.id, existing.selectedLeafId) : [];
  }
  const edited = existing ? await findMessage(existing.id, editOf) : null;
  if (!(existing && edited) || edited.role !== "user") {
    refuse("not-found", "messageMissing");
  }
  return messagePath(existing.id, edited.parentId);
}

async function planSubmit(
  user: SessionUser,
  existing: Chat | null,
  raw: unknown,
  editOf: string | undefined,
): Promise<PlannedTurn> {
  const parsed = userMessageSchema.safeParse(raw);
  if (!parsed.success) {
    // The schema's own refusals name their sentence (`request.ts`); zod's
    // own messages go to API clients only.
    const issue = parsed.error.issues[0]?.message;
    if (isRefusalReason(issue)) {
      refuse("invalid-request", issue);
    }
    refuse("invalid-request", "invalidMessage", undefined, issue);
  }
  const attachmentIds = attachmentIdsOf(parsed.data);
  const owned = await verifyAttachmentsOwned({
    attachmentIds,
    userId: user.id,
  });
  if (!owned) {
    refuse("attachment-unavailable", "attachmentUnavailable");
  }
  // The client picks the message id. Sent again into the user's own chats,
  // it is a duplicate. Taken in someone else's chat (never by chance: ids
  // are random UUIDs), the message gets a new id instead, so the answer is
  // the same as for an unused id and says nothing about other users' data.
  const [taken] = await db
    .select({ ownerId: chat.userId })
    .from(message)
    .innerJoin(chat, eq(chat.id, message.chatId))
    .where(eq(message.id, parsed.data.id));
  if (taken?.ownerId === user.id) {
    refuse("duplicate-message", "duplicateMessage");
  }
  const userMessage = taken
    ? { ...parsed.data, id: crypto.randomUUID() }
    : parsed.data;
  const path = await submitPath(existing, editOf);
  return {
    trigger: "submit",
    parentId: userMessage.id,
    history: [
      ...path.map(toUIMessage),
      { id: userMessage.id, role: "user", parts: userMessage.parts },
    ],
    userMessage,
    continueFrom: null,
    base: null,
    titleFrom:
      path.length === 0 && !existing?.title ? textOf(userMessage) : null,
  };
}

/** The stored (always full) usage of a message's metadata. */
function fullUsageOf(metadata: unknown) {
  const usage = (metadata as ChatMessageMetadata | null)?.usage;
  return isFullUsage(usage) ? usage : undefined;
}

/** Message states that wait for the user's answer. */
const AWAITING = new Set(["awaiting-approval", "awaiting-input"]);

/**
 * Continue an assistant message that waits for the user: approval answers,
 * answers to its questions, or both. Every request of the message must be
 * answered; only the answers are taken from the client.
 */
async function planContinue(
  existing: Chat,
  raw: unknown,
): Promise<PlannedTurn> {
  const parsed = approvalMessageSchema.safeParse(raw);
  if (!parsed.success) {
    refuse("invalid-request", "invalidAnswer");
  }
  const target = await findMessage(existing.id, parsed.data.id);
  if (
    target?.role !== "assistant" ||
    !AWAITING.has(target.status) ||
    existing.selectedLeafId !== target.id
  ) {
    refuse("not-found", "nothingWaiting");
  }
  const approvals = applyApprovals(
    toUIMessage(target),
    readApprovalAnswers(parsed.data.parts),
  );
  const questions = approvals
    ? applyQuestionAnswers(
        approvals.message,
        readQuestionAnswers(parsed.data.parts),
      )
    : null;
  if (!(approvals && questions)) {
    refuse("invalid-request", "answerMismatch");
  }
  if (
    approvals.answered + questions.answered === 0 ||
    approvals.pending + questions.pending > 0
  ) {
    refuse("invalid-request", "answerIncomplete");
  }
  const continued = questions.message;
  const path = await messagePath(existing.id, target.parentId);
  return {
    trigger: questions.answered > 0 ? "answer" : "approval",
    parentId: target.parentId,
    history: [...path.map(toUIMessage), continued],
    userMessage: null,
    continueFrom: continued,
    base: usageBaseOf(fullUsageOf(target.metadata)),
    titleFrom: null,
  };
}

async function planRegenerate(
  existing: Chat,
  messageId: string | undefined,
): Promise<PlannedTurn> {
  const target = messageId ? await findMessage(existing.id, messageId) : null;
  if (!target) {
    refuse("not-found", "messageMissing");
  }
  const parentId = target.role === "assistant" ? target.parentId : target.id;
  const path = await messagePath(existing.id, parentId);
  if (path.at(-1)?.role !== "user") {
    refuse("invalid-request", "cannotRegenerate");
  }
  return {
    trigger: "regenerate",
    parentId,
    history: path.map(toUIMessage),
    userMessage: null,
    continueFrom: null,
    base: null,
    titleFrom: null,
  };
}

async function plan(
  user: SessionUser,
  body: ChatRequest,
  existing: Chat | null,
): Promise<PlannedTurn> {
  if (body.trigger === "regenerate-message") {
    if (!existing) {
      refuse("not-found", "chatNotFound");
    }
    return planRegenerate(existing, body.messageId);
  }
  if (!body.message) {
    refuse("invalid-request", "messageRequired");
  }
  if (body.message.role === "assistant") {
    if (!existing) {
      refuse("not-found", "chatNotFound");
    }
    return planContinue(existing, body.message);
  }
  return planSubmit(user, existing, body.message, body.editOf);
}

/** Under the mock, `mock:compact` in the message compacts like a threshold. */
async function mockCompactionRequested(
  message: ChatUIMessage,
): Promise<boolean> {
  if (!env.AI_MOCK) {
    return false;
  }
  const { detectScenario, withoutSnapshotBlocks } = await import(
    "@/lib/ai/mock/scenarios"
  );
  const text = message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ");
  return detectScenario(withoutSnapshotBlocks(text)) === "compact";
}

/**
 * Whether the conversation's prompt cache is probably still alive: the
 * latest model call of its last answer started within
 * `PROMPT_CACHE_WARM_MS`.
 */
export async function cacheIsWarm(
  chatId: string,
  history: readonly ChatUIMessage[],
) {
  const answer = history.findLast((message) => message.role === "assistant");
  const startedAt = answer
    ? await lastAnswerCallAt(chatId, {
        id: answer.id,
        branched: answer.metadata?.branched === true,
      })
    : null;
  return (
    startedAt !== null &&
    Date.now() - startedAt.getTime() < PROMPT_CACHE_WARM_MS
  );
}

/**
 * The branch's latest summary, and whether this turn compacts.
 *
 * - A new user message compacts (`new`) when the history since the latest
 *   summary has reached the model's threshold (`compactionDue`). Its
 *   memory snapshot is attached again (`withMemorySnapshot`).
 * - A regeneration of a message that has a summary starts from it
 *   (`kept`); one without reads its history as it is (it has no new
 *   message to carry the memory snapshot the summary would replace).
 * - Approvals and answers continue a message mid-turn, from the summary
 *   its turn started from.
 *
 * Decided here, once per turn, never in the workflow.
 */
async function withCompaction(
  chatId: string,
  planned: PlannedTurn,
  modelId: ModelId,
): Promise<TurnPlan> {
  const compaction = await latestCompaction(chatId, planned.history);
  const last = planned.history.at(-1);
  const plain: TurnPlan = { ...planned, compaction, compact: null };
  if (last?.role !== "user") {
    return plain;
  }
  if (planned.trigger === "regenerate") {
    return compaction?.messageId === last.id
      ? { ...plain, compact: { mode: "kept", messageId: last.id } }
      : plain;
  }
  const kept = afterCompaction(planned.history, compaction);
  const due =
    planned.trigger === "submit" &&
    kept.length > 1 &&
    (compactionDue(kept, modelId) || (await mockCompactionRequested(last)));
  if (!due) {
    return plain;
  }
  return {
    ...plain,
    compact: {
      mode: "new",
      messageId: last.id,
      warmCache: await cacheIsWarm(chatId, kept),
    },
  };
}

/**
 * Attach the snapshot of the user's saved memories to a new user message,
 * as its first part, when one is due (`memoryPartToAttach`: the user has
 * memories and the branch has no snapshot yet, or the memories changed
 * since the branch's last one). Only a turn that adds a user message gets
 * one; approvals, answers and regenerations replay the history as stored.
 * The same part goes into the stored message and the run's history, so
 * the first request and every replay send the same bytes.
 */
async function withMemorySnapshot(
  user: SessionUser,
  turn: TurnPlan,
): Promise<TurnPlan> {
  const { userMessage } = turn;
  const last = turn.history.at(-1);
  if (!(userMessage && last?.id === userMessage.id)) {
    return turn;
  }
  const entries = await listMemories(user.id);
  const earlier = afterCompaction(turn.history, turn.compaction).slice(0, -1);
  // Right after a summary (this turn's own, or one the user asked for at the
  // answer before) the snapshot is attached again: the summary replaces the
  // earlier ones (an empty memory too, so `(none)` replaces facts the
  // summary may still carry). Otherwise it is due when it changed since the
  // last one the model still reads.
  const followsSummary =
    turn.compact?.mode === "new" ||
    (turn.compaction !== null && earlier.length === 0);
  const part = followsSummary
    ? memoryPartToAttach({
        previous:
          entries.length > 0 || lastMemorySnapshot(turn.history) !== null
            ? ""
            : null,
        entries,
      })
    : memoryPartToAttach({
        previous: lastMemorySnapshot(earlier),
        entries,
      });
  if (!part) {
    return turn;
  }
  return {
    ...turn,
    // Stored as is; `request.ts` never lets a client send a `data-*` part.
    userMessage: {
      ...userMessage,
      parts: [part, ...userMessage.parts],
    },
    history: [
      ...turn.history.slice(0, -1),
      { ...last, parts: [part, ...last.parts] },
    ],
  };
}

/**
 * Every turn sends the conversation's attachments again, inline. Refuse a
 * turn whose history carries more PDF pages or bytes than one request to
 * the model can hold, instead of letting the provider fail it. Admins too:
 * it is the provider's limit, not a quota.
 */
export async function checkAttachmentBudget(
  user: SessionUser,
  turn: Pick<TurnPlan, "history" | "compaction">,
) {
  const totals = await conversationAttachmentTotals({
    // Files before the branch's latest summary are no longer sent.
    attachmentIds: attachmentIdsInHistory(
      afterCompaction(turn.history, turn.compaction),
    ),
    userId: user.id,
  });
  if (
    totals.pages > MAX_CONVERSATION_PDF_PAGES ||
    totals.bytes > MAX_CONVERSATION_ATTACHMENT_BYTES
  ) {
    refuse("attachments-too-large", "attachmentsTooLarge");
  }
}

export async function checkLimits(user: SessionUser): Promise<Response | null> {
  // The session check already signs a banned account out; this closes the
  // window between that check and a ban made a moment later.
  if (await isUserBanned(user.id)) {
    return chatErrorResponse("account-suspended", "accountSuspended");
  }
  // Admins are paused too: the switch stops all new model spend.
  if (!(await readAppSettings()).chatEnabled) {
    return chatErrorResponse("chat-paused", "chatPaused");
  }
  const limit = await consumeRateLimit(`chat:turn:${user.id}`, TURN_RATE_LIMIT);
  if (!limit.allowed) {
    return chatErrorResponse("rate-limited", "rateLimited", limit.retryAfter);
  }
  // Admins are metered but never blocked for credits (`user.isAdmin` is
  // `session.ts`'s decision; the run row keeps it as `credit_exempt`).
  // Checking also issues the sign-up grant on an account's first turn.
  if (!user.isAdmin && (await getCreditBalance(user.id)).remainingMicros <= 0) {
    return chatErrorResponse("out-of-credits", "outOfCredits");
  }
  return null;
}

export function modelSpec(
  userId: string,
  modelId: ModelId,
  purpose: ChatModelSpec["purpose"],
): ChatModelSpec {
  return {
    provider: env.AI_MOCK ? "mock" : "anthropic",
    modelId,
    userId,
    purpose,
  };
}

type Started = Run<Awaited<ReturnType<typeof chatTurn>>>;

/** `start`'s options for a run of `chatId`: the chat's hook token. */
type ChatRunOptions = { hook: { token: string } };

/** Whether the run ended within `timeoutMs`. */
async function runEnded(runId: string, timeoutMs: number): Promise<boolean> {
  const other = getRun(runId);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const status = await other.status;
    if (status !== "running" && status !== "pending") {
      return true;
    }
    if (Date.now() > deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

/** How long a turn waits for the chat's previous run to finish saving. */
const PREVIOUS_RUN_WAIT_MS = 10_000;

/**
 * The chat once its previous run has saved. A run's stream closes before
 * its last step saves the message (`finalizeTurn`), so the browser can
 * answer an approval, answer a question or send the next message while the
 * stored copy still says `streaming` and lacks the answer's parts. Planning
 * from that copy would refuse the answer ("nothing waiting") or leave the
 * answer out of the history. Wait for the run to end (its save clears
 * `activeRunId` in the same transaction), then read the chat again. A run
 * that is still going after the wait is a turn in progress: `run-active`.
 */
export async function afterPreviousRun(
  userId: string,
  existing: Chat,
): Promise<Chat> {
  if (!existing.activeRunId) {
    return existing;
  }
  const ended = await runEnded(
    existing.activeRunId,
    PREVIOUS_RUN_WAIT_MS,
  ).catch((error: unknown) => {
    // A run that died without saving, since removed from workflow storage:
    // nothing left to wait for.
    if (WorkflowRunNotFoundError.is(error)) {
      return true;
    }
    throw error;
  });
  if (!ended) {
    refuse("run-active", "runActive");
  }
  const fresh = await findOwnedChat(userId, existing.id);
  if (!fresh) {
    refuse("not-found", "chatNotFound");
  }
  return fresh;
}

/** Another run of the chat ended since the request was planned. */
class StalePlanError extends Error {}

/**
 * Plan and start a run, and once more from the start when another run held
 * the chat meanwhile: what that one saved (an answer, a summary) belongs in
 * the plan. A turn that answered from a history the stored summary does not
 * know would leave thinking bound to messages no later turn sends.
 */
export async function withFreshPlan<T>(attempt: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof StalePlanError)) {
        throw error;
      }
      if (tries === 2) {
        refuse("run-active", "runActive");
      }
    }
  }
}

/**
 * Start the run with the chat's hook token. A previous run keeps the token
 * for a moment after its last chunk (its final step is still saving, and a
 * new chat's title may still be on its way), so on a conflict wait for that
 * run to end, then plan again (`withFreshPlan`). Refused while it goes on.
 */
export async function startRun<T>(
  chatId: string,
  launch: (options: ChatRunOptions) => Promise<Run<T>>,
): Promise<Run<T>> {
  try {
    return await launch({ hook: { token: chatHookToken(chatId) } });
  } catch (error) {
    if (!HookConflictError.is(error)) {
      throw error;
    }
    if (
      error.conflictingRunId &&
      (await runEnded(error.conflictingRunId, PREVIOUS_RUN_WAIT_MS))
    ) {
      throw new StalePlanError();
    }
    refuse("run-active", "runActive");
  }
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Mark the questions this turn answers as answered. Their `tool_call` rows
 * keep no input or output: questions and answers are conversation content.
 */
async function answerQuestionRows(
  tx: Transaction,
  continued: ChatUIMessage,
  now: Date,
) {
  const ids = continued.parts.flatMap((part) => {
    const loose = part as { type: string; toolCallId?: string; state?: string };
    return loose.type === `tool-${ASK_USER_TOOL}` &&
      loose.state === "output-available" &&
      typeof loose.toolCallId === "string"
      ? [loose.toolCallId]
      : [];
  });
  if (ids.length === 0) {
    return;
  }
  await tx
    .update(toolCall)
    .set({ status: "succeeded", finishedAt: now, updatedAt: now })
    .where(
      and(
        eq(toolCall.messageId, continued.id),
        eq(toolCall.status, "awaiting-input"),
        inArray(toolCall.toolCallId, ids),
      ),
    );
}

/** The waiting answer streams again, under the new run. */
async function continueAnswer(
  tx: Transaction,
  continued: ChatUIMessage,
  parentId: string | null,
  { messageId, runId, now }: { messageId: string; runId: string; now: Date },
) {
  await tx
    .update(message)
    .set({ status: "streaming", runId, updatedAt: now })
    .where(eq(message.id, messageId));
  // Shared while it waited (no longer possible, `sharing/owner.ts`): its
  // viewers keep what came before, never what is written from here on.
  if (parentId) {
    await tx
      .update(chatShare)
      .set({ leafMessageId: parentId })
      .where(eq(chatShare.leafMessageId, messageId));
  }
  await answerQuestionRows(tx, continued, now);
}

/**
 * What became of a turn's records: saved, refused because the chat is gone,
 * or refused because another turn began after this one was planned.
 */
type Recorded = "saved" | "gone" | "stale";

/**
 * Save what the turn adds, now that the run exists. One transaction, under
 * the chat's row lock: of two turns planned from the same state (an approval
 * declined in one tab and given in another), only the first is saved.
 */
async function recordTurn(input: {
  user: SessionUser;
  chatId: string;
  isNewChat: boolean;
  plan: TurnPlan;
  runId: string;
  assistantMessageId: string;
  modelId: ModelId;
  effort: Effort;
  /** The concurrency slot, given back now that the run row counts. */
  claimId: string;
  timeZone: string | null;
  /** The mode the run was started with (`ChatTurnInput.permissionMode`). */
  permissionMode: ToolPermissionMode;
  /** Turns the chat had started when this one was planned (`countRuns`). */
  runsSeen: number;
}): Promise<Recorded> {
  const { plan: turn } = input;
  const now = new Date();
  return db.transaction(async (tx) => {
    if (input.isNewChat) {
      await tx
        .insert(chat)
        .values({
          id: input.chatId,
          userId: input.user.id,
          modelId: input.modelId,
          effort: input.effort,
        })
        .onConflictDoNothing({ target: chat.id });
    }
    const [owned] = await tx
      .select({ id: chat.id })
      .from(chat)
      .where(and(eq(chat.id, input.chatId), eq(chat.userId, input.user.id)))
      .for("update");
    if (!owned) {
      return "gone";
    }
    if ((await countRuns(input.chatId, tx)) !== input.runsSeen) {
      return "stale";
    }
    if (turn.userMessage) {
      // A new message instead of answering declines an approval request
      // and dismisses questions (the history sends them to the model so).
      await tx
        .update(message)
        .set({ status: "completed", updatedAt: now })
        .where(
          and(
            eq(message.chatId, input.chatId),
            inArray(message.status, ["awaiting-approval", "awaiting-input"]),
          ),
        );
      await tx
        .update(toolCall)
        .set({ status: "unanswered", updatedAt: now })
        .where(
          and(
            eq(toolCall.userId, input.user.id),
            eq(toolCall.status, "awaiting-input"),
            inArray(
              toolCall.messageId,
              tx
                .select({ id: message.id })
                .from(message)
                .where(eq(message.chatId, input.chatId)),
            ),
          ),
        );
      await tx.insert(message).values({
        id: turn.userMessage.id,
        chatId: input.chatId,
        parentId: turn.history.at(-2)?.id ?? null,
        role: "user",
        parts: turn.userMessage.parts,
        status: "completed",
      });
    }
    if (turn.continueFrom) {
      await continueAnswer(tx, turn.continueFrom, turn.parentId, {
        messageId: input.assistantMessageId,
        runId: input.runId,
        now,
      });
    } else {
      await tx.insert(message).values({
        id: input.assistantMessageId,
        chatId: input.chatId,
        parentId: turn.parentId,
        role: "assistant",
        parts: [],
        metadata: {
          runId: input.runId,
          requestedModel: input.modelId,
          effort: input.effort,
          status: "streaming",
        } satisfies ChatMessageMetadata,
        status: "streaming",
        runId: input.runId,
      });
    }
    await tx.insert(run).values({
      id: input.runId,
      chatId: input.chatId,
      userId: input.user.id,
      assistantMessageId: input.assistantMessageId,
      userMessageId: turn.continueFrom ? null : turn.parentId,
      trigger: turn.trigger,
      requestedModelId: input.modelId,
      effort: input.effort,
      messageUsageBase: turn.base as Record<string, unknown> | null,
      creditExempt: input.user.isAdmin,
      timeZone: input.timeZone,
      permissionMode: input.permissionMode,
      startedAt: now,
    });
    await tx.delete(turnStart).where(eq(turnStart.id, input.claimId));
    await tx
      .update(chat)
      .set({
        activeRunId: input.runId,
        activeMessageId: input.assistantMessageId,
        selectedLeafId: input.assistantMessageId,
        modelId: input.modelId,
        effort: input.effort,
        lastMessageAt: now,
        // The user is looking at this chat right now.
        lastReadAt: now,
        updatedAt: now,
      })
      .where(eq(chat.id, input.chatId));
    return "saved";
  });
}

export function stopQuietly(chatId: string, runId: string) {
  resumeHook<ChatControl>(chatHookToken(chatId), { type: "stop", runId }).catch(
    (error: unknown) => log.error("[chat] could not stop run", runId, error),
  );
}

async function parseBody(request: Request): Promise<ChatRequest> {
  let raw: unknown;
  try {
    raw = await readJsonBody(request, MAX_REQUEST_BODY_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      refuse("too-large", "tooLarge");
    }
    refuse("invalid-request", "notJson");
  }
  const parsed = chatRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // The client shows "Invalid request."; the detail is for API clients.
    refuse(
      "invalid-request",
      "invalidRequest",
      undefined,
      issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : undefined,
    );
  }
  return parsed.data;
}

export async function startChatTurn(
  request: Request,
  user: SessionUser,
): Promise<Response> {
  try {
    const response = await startChatTurnOrRefuse(request, user);
    reportRefusal(user.id, response);
    return response;
  } catch (error) {
    if (error instanceof PlanError) {
      reportRefusal(user.id, error.response);
      return error.response;
    }
    throw error;
  }
}

/**
 * The turn against the stored conversation, once the chat's previous run
 * has saved (`afterPreviousRun`), within the attachment budget, with the
 * memory snapshot when one is due. Whether memory is on is decided here,
 * once per turn, on the server: the tools, the prompt paragraph and the
 * snapshot follow it. `runsSeen` is read before the conversation, so a turn
 * that begins in between always shows in it (`countRuns`).
 */
async function planTurn(
  user: SessionUser,
  body: ChatRequest,
  found: Chat | null,
  modelId: ModelId,
): Promise<{ turn: TurnPlan; memory: boolean; runsSeen: number }> {
  const { existing, runsSeen } = await currentState(user.id, body.id, found);
  const memory = await isMemoryEnabled(user.id);
  const planned = await withCompaction(
    body.id,
    await plan(user, body, existing),
    modelId,
  );
  await checkAttachmentBudget(user, planned);
  const turn = memory ? await withMemorySnapshot(user, planned) : planned;
  return { turn, memory, runsSeen };
}

/** The chat as it stands with no turn running, and the turns it has had. */
async function currentState(
  userId: string,
  chatId: string,
  found: Chat | null,
): Promise<{ existing: Chat | null; runsSeen: number }> {
  if (found) {
    await afterPreviousRun(userId, found);
  }
  const runsSeen = await countRuns(chatId);
  const existing = found && (await findOwnedChat(userId, chatId));
  if (found && !existing) {
    refuse("not-found", "chatNotFound");
  }
  // Another turn began since. (The same run still named here is one that
  // died without saving: nothing is left to wait for.)
  if (existing?.activeRunId && existing.activeRunId !== found?.activeRunId) {
    refuse("run-active", "runActive");
  }
  return { existing, runsSeen };
}

function refuseUnsaved(outcome: Recorded) {
  if (outcome === "stale") {
    refuse("run-active", "runActive");
  }
  if (outcome === "gone") {
    refuse("not-found", "chatNotFound");
  }
}

async function startChatTurnOrRefuse(
  request: Request,
  user: SessionUser,
): Promise<Response> {
  const body = await parseBody(request);
  const found = await findOwnedChat(user.id, body.id);
  // Someone else's chat looks exactly like a missing one... except that a
  // missing id can be claimed by a first message. Claiming an id that is
  // taken fails like any unknown chat.
  if (!found && (await chatExists(body.id))) {
    refuse("not-found", "chatNotFound");
  }
  const selection = parseModelSelection(
    body.model ?? found?.modelId ?? DEFAULT_MODEL_ID,
    body.effort ?? (body.model ? undefined : found?.effort),
  );
  if (!selection.ok) {
    refuse("invalid-request", selection.error);
  }
  // A retried message is answered only after every check a new turn passes.
  const early =
    (await checkLimits(user)) ?? (await retriedSubmit(user, body, found));
  if (early) {
    return early;
  }
  return withFreshPlan(() => planAndStart(user, body, selection));
}

/** One attempt at the turn, from the chat as it is now. */
async function planAndStart(
  user: SessionUser,
  body: ChatRequest,
  selection: { modelId: ModelId; effort: Effort },
): Promise<Response> {
  const found = await findOwnedChat(user.id, body.id);
  const { turn, memory, runsSeen } = await planTurn(
    user,
    body,
    found,
    selection.modelId,
  );
  const assistantMessageId = turn.continueFrom
    ? turn.continueFrom.id
    : crypto.randomUUID();
  const input = await turnInput(user, body.id, turn, {
    assistantMessageId,
    selection,
    memory,
  });
  const timeZone = await userTimeZone(body);

  // Claimed only now, after every check that can refuse the turn, and held
  // until the run row exists: parallel requests cannot all pass the cap.
  const claimId = await claimTurnStart(user.id);
  if (!claimId) {
    return concurrencyLimited();
  }
  let recorded = false;
  try {
    const started = await startRun(body.id, (options) =>
      start(chatTurn, [input], options),
    );
    const outcome = await recordOrStop({
      user,
      chatId: body.id,
      isNewChat: !found,
      plan: turn,
      runId: started.runId,
      assistantMessageId,
      modelId: selection.modelId,
      effort: selection.effort,
      claimId,
      timeZone,
      permissionMode: input.permissionMode ?? "ask",
      runsSeen,
    });
    refuseUnsaved(outcome);
    recorded = true;
    reportMessage(user.id, {
      trigger: turn.trigger,
      model: selection.modelId,
      effort: selection.effort,
      firstMessage: !found,
      userMessage: turn.userMessage,
      connections: input.connections === true,
      memory,
      compacted: turn.compact?.mode === "new",
    });
    return await respond(user, body.id, turn, started, {
      assistantMessageId,
      selection,
    });
  } finally {
    if (!recorded) {
      await releaseTurnStart(claimId);
    }
  }
}

/**
 * A message sent again whose first POST did start its turn (the browser
 * lost the answer, not the request): the chat's active run answers this
 * very message. Answered as a reconnect to that run from chunk 0, with its
 * run id, exactly like the first response; nothing is started, claimed or
 * written. Any other message already stored stays a `duplicate-message`
 * (`planSubmit`).
 */
async function retriedSubmit(
  user: SessionUser,
  body: ChatRequest,
  existing: Chat | null,
): Promise<Response | null> {
  const messageId = z.uuid().safeParse(body.message?.id);
  if (
    !existing ||
    body.trigger !== "submit-message" ||
    body.message?.role !== "user" ||
    !messageId.success ||
    !(existing.activeRunId && existing.activeMessageId)
  ) {
    return null;
  }
  const [answer] = await db
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.id, existing.activeMessageId),
        eq(message.chatId, existing.id),
        eq(message.role, "assistant"),
        eq(message.parentId, messageId.data.toLowerCase()),
      ),
    );
  if (!answer) {
    return null;
  }
  return streamRun(user, existing.id, existing.activeRunId);
}

async function turnInput(
  user: SessionUser,
  chatId: string,
  turn: TurnPlan,
  {
    assistantMessageId,
    selection,
    memory,
  }: {
    assistantMessageId: string;
    selection: { modelId: ModelId; effort: Effort };
    memory: boolean;
  },
): Promise<Parameters<typeof chatTurn>[0]> {
  return {
    chatId,
    // Decided here, per turn, on the server; never from the request.
    connections: connectionsEnabled(),
    memory,
    servers: mcpServersEnabled() && (await hasEnabledServer(user.id)),
    permissionMode: await getToolPermissionMode(user.id),
    assistantMessageId,
    messages: await toModelHistory(turn.history, {
      continuing: turn.continueFrom !== null,
      compaction: turn.compaction,
    }),
    ...(turn.compact ? { compaction: turn.compact } : {}),
    model: modelSpec(user.id, selection.modelId, "chat"),
    effort: selection.effort,
    maxSteps: MAX_STEPS_PER_RUN,
    base: turn.base,
    ...(turn.continueFrom ? { continueFrom: turn.continueFrom } : {}),
    titleFrom: turn.titleFrom,
    titleModel:
      turn.titleFrom === null
        ? null
        : modelSpec(user.id, TITLE_MODEL_ID, "title"),
  };
}

/**
 * The user's time zone: what the browser sent with the request, else the
 * `tz` cookie (tabs opened before the request carried it), in its
 * canonical spelling. Null when neither is a real zone.
 */
async function userTimeZone(body: ChatRequest): Promise<string | null> {
  const cookie = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  for (const zone of [body.timeZone, cookie && safeDecode(cookie)]) {
    if (isTimeZone(zone)) {
      return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions()
        .timeZone;
    }
  }
  return null;
}

function safeDecode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/** `recordTurn`, stopping the run when it could not be recorded. */
async function recordOrStop(
  input: Parameters<typeof recordTurn>[0],
): Promise<Recorded> {
  let outcome: Recorded | null = null;
  try {
    outcome = await recordTurn(input);
  } finally {
    if (outcome !== "saved") {
      stopQuietly(input.chatId, input.runId);
    }
  }
  return outcome;
}

function concurrencyLimited(): Response {
  return chatErrorResponse("concurrency-limit", "concurrencyLimit");
}

async function respond(
  user: SessionUser,
  chatId: string,
  turn: TurnPlan,
  started: Started,
  {
    assistantMessageId,
    selection,
  }: {
    assistantMessageId: string;
    selection: { modelId: ModelId; effort: Effort };
  },
): Promise<Response> {
  if (turn.userMessage) {
    await linkAttachmentsToMessage({
      attachmentIds: attachmentIdsInHistory([turn.userMessage]),
      chatId,
      messageId: turn.userMessage.id,
      userId: user.id,
    });
  }
  return runStreamResponse(
    started.getReadable<ModelCallStreamPart>({ startIndex: 0 }),
    {
      runId: started.runId,
      messageId: assistantMessageId,
      requestedModel: selection.modelId,
      effort: selection.effort,
      base: turn.base,
    },
    { chatId, viewer: { showUsage: user.isAdmin } },
  );
}

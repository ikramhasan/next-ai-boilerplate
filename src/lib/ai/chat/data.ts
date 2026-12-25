import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from "drizzle-orm";
import { deleteRuns, resumeHook } from "workflow/api";
import type {
  RunData,
  RunModelStep,
  RunStep,
  RunStepStatus,
  RunToolStep,
} from "@/components/ui/run-inspector";
import { db } from "@/db/client";
import {
  charge,
  chat,
  message,
  modelCall,
  run,
  toolCall,
  toolCharge,
} from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import type { Locale } from "@/i18n/config";
import { getServerTranslator } from "@/i18n/server";
import { utcDayStart } from "@/lib/ai/limits";
import { type Effort, type ModelId, storedModelId } from "@/lib/ai/models";
import { deleteChatAttachments } from "@/lib/attachments/model";
import type { BranchedFrom } from "@/lib/chat-ui/chat-snapshot";
import { chatErrorText } from "@/lib/chat-ui/errors";
import {
  findOwnedChat,
  type MessageRow,
  messagePath,
  toUIMessage,
} from "./chat-store";
import { type ChatControl, chatHookToken } from "./control";
import { settleUnanswered } from "./history";
import type {
  ChatErrorInfo,
  ChatMessageMetadata,
  ChatMessageStatus,
  ChatUIMessage,
} from "./types";
import { redactMessage, type UsageViewer } from "./usage-visibility";

/*
 * The chat's data-access module for Server Components and server actions.
 * Every function takes the signed-in user's id (from `requireUser()` /
 * `requireApiUser()`, never from the client) and only reads or changes that
 * user's rows: another user's chat behaves exactly like a missing one
 * (null / false).
 */

const NANO_USD_PER_USD = 1_000_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID.test(value);
}

// --- Chat list ----------------------------------------------------------------

export interface ChatSummary {
  id: string;
  /** Null until the title is generated (show "New chat"). */
  title: string | null;
  modelId: ModelId;
  effort: Effort;
  pinned: boolean;
  archived: boolean;
  createdAt: Date;
  lastMessageAt: Date;
  /** An answer is being written right now. */
  running: boolean;
  /** A turn ended after the owner last looked (`markChatRead`). */
  unread: boolean;
  /**
   * Whether the chat is shared (`src/lib/sharing/`): with anyone who has
   * the link, with invited people only, or not at all.
   */
  sharing: ChatSharing;
}

export type ChatSharing = "public" | "restricted" | null;

type ChatRow = typeof chat.$inferSelect;

/**
 * SQL: `is_public` of the chat's share, null without one or once an admin
 * took it down (nobody can open it, so the lists do not call it shared).
 */
export const SHARE_PUBLIC = sql<
  boolean | null
>`case when ${chatShare.takenDownAt} is null then ${chatShare.isPublic} end`;

/** The `sharing` of a chat from `SHARE_PUBLIC` (null: not shared). */
export function sharingOf(isPublic: boolean | null): ChatSharing {
  if (isPublic === null) {
    return null;
  }
  return isPublic ? "public" : "restricted";
}

export function summaryOf(row: ChatRow, sharing: ChatSharing): ChatSummary {
  return {
    id: row.id,
    title: row.title,
    modelId: storedModelId(row.modelId),
    effort: row.effort as Effort,
    pinned: row.pinnedAt !== null,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
    lastMessageAt: row.lastMessageAt,
    running: row.activeRunId !== null,
    unread:
      row.activeRunId === null &&
      (row.lastReadAt === null || row.lastMessageAt > row.lastReadAt),
    sharing,
  };
}

interface Cursor {
  /** 0 pinned, 1 not. */
  p: 0 | 1;
  t: string;
  id: string;
}

function encodeCursor(row: ChatRow): string {
  const cursor: Cursor = {
    p: row.pinnedAt ? 0 : 1,
    t: row.lastMessageAt.toISOString(),
    id: row.id,
  };
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(value: string | undefined): Cursor | null {
  if (!value) {
    return null;
  }
  try {
    const cursor = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Cursor;
    return (cursor.p === 0 || cursor.p === 1) &&
      typeof cursor.t === "string" &&
      isUuid(cursor.id) &&
      !Number.isNaN(Date.parse(cursor.t))
      ? cursor
      : null;
  } catch {
    return null;
  }
}

/**
 * The user's chats: pinned first, then the most recent. Archived chats are
 * listed only with `archived: true` (and then only those). Pass
 * `nextCursor` back for the next page. Search is `searchChats` (`search.ts`).
 */
export async function listChats(
  userId: string,
  options: {
    archived?: boolean;
    limit?: number;
    cursor?: string;
  } = {},
): Promise<{ items: ChatSummary[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
  const pinnedRank = sql<number>`(case when ${chat.pinnedAt} is null then 1 else 0 end)`;
  const conditions = [
    eq(chat.userId, userId),
    options.archived ? isNotNull(chat.archivedAt) : isNull(chat.archivedAt),
  ];
  const cursor = decodeCursor(options.cursor);
  if (cursor) {
    // Rows after the cursor in (pinned first, newest first, id) order.
    const at = new Date(cursor.t);
    conditions.push(sql`(
      ${pinnedRank} > ${cursor.p}
      or (${pinnedRank} = ${cursor.p} and (
        ${chat.lastMessageAt} < ${at}
        or (${chat.lastMessageAt} = ${at} and ${chat.id} < ${cursor.id})
      ))
    )`);
  }
  const rows = await db
    .select({ ...getTableColumns(chat), sharePublic: SHARE_PUBLIC })
    .from(chat)
    .leftJoin(chatShare, eq(chatShare.chatId, chat.id))
    .where(and(...conditions))
    .orderBy(asc(pinnedRank), desc(chat.lastMessageAt), desc(chat.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ sharePublic, ...row }) =>
      summaryOf(row, sharingOf(sharePublic)),
    ),
    nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
  };
}

// --- One chat -------------------------------------------------------------------

export interface LoadedMessage {
  message: ChatUIMessage;
  parentId: string | null;
  status: ChatMessageStatus;
  createdAt: Date;
  /** Messages with the same parent (this one included), oldest first. */
  siblingIds: string[];
  /** 0-based position among `siblingIds`. */
  siblingIndex: number;
  siblingCount: number;
}

export interface LoadedChat {
  chat: ChatSummary;
  /** The selected branch, root first; feed `uiMessages` to `useChat`. */
  messages: LoadedMessage[];
  uiMessages: ChatUIMessage[];
  /**
   * The run streaming right now and the message it writes (the last of
   * `uiMessages`). When set, call `resumeStream()` on load.
   */
  activeRunId: string | null;
  activeMessageId: string | null;
  /** The chat it was branched off from, for its owner (`loadChat`) only. */
  branchedFrom: BranchedFrom | null;
}

type TreeNode = { id: string; parentId: string | null; createdAt: Date };

async function chatTree(chatId: string): Promise<TreeNode[]> {
  return db
    .select({
      id: message.id,
      parentId: message.parentId,
      createdAt: message.createdAt,
    })
    .from(message)
    .where(eq(message.chatId, chatId))
    .orderBy(asc(message.createdAt), asc(message.id));
}

function childrenByParent(tree: TreeNode[]): Map<string | null, string[]> {
  const children = new Map<string | null, string[]>();
  for (const node of tree) {
    const list = children.get(node.parentId) ?? [];
    list.push(node.id);
    children.set(node.parentId, list);
  }
  return children;
}

/**
 * The chat with its selected branch, or null (missing or not the user's).
 * Message usage is included only when `viewer.showUsage` (admins; see
 * `usage-visibility.ts`).
 */
export async function loadChat(
  userId: string,
  chatId: string,
  viewer: UsageViewer,
): Promise<LoadedChat | null> {
  if (!isUuid(chatId)) {
    return null;
  }
  const row = await findOwnedChat(userId, chatId.toLowerCase());
  if (!row) {
    return null;
  }
  const [path, tree, branchedFrom, [share]] = await Promise.all([
    messagePath(row.id, row.selectedLeafId),
    chatTree(row.id),
    branchedFromOf(row),
    db
      .select({ isPublic: SHARE_PUBLIC })
      .from(chatShare)
      .where(eq(chatShare.chatId, row.id)),
  ]);
  return {
    ...loadedChatOf(
      row,
      sharingOf(share?.isPublic ?? null),
      path,
      tree,
      viewer,
    ),
    branchedFrom,
  };
}

async function branchedFromOf(row: ChatRow): Promise<BranchedFrom | null> {
  if (!(row.branchedFromChatId && row.branchedFromMessageId)) {
    return null;
  }
  const source = await findOwnedChat(row.userId, row.branchedFromChatId);
  return source
    ? {
        chatId: source.id,
        messageId: row.branchedFromMessageId,
        title: source.title,
      }
    : null;
}

/**
 * The user sent a new message instead of answering what this one asked
 * (`recordTurn`): its column says it is over, its metadata still "waiting".
 */
function movedOnFrom(stored: MessageRow): boolean {
  const { status } = (stored.metadata ?? {}) as ChatMessageMetadata;
  return (
    stored.status === "completed" &&
    (status === "awaiting-approval" || status === "awaiting-input")
  );
}

/** A stored message with its time (`ChatMessageMetadata.sentAt`). */
function withSentAt(stored: MessageRow): ChatUIMessage {
  const message = toUIMessage(stored);
  const loaded = movedOnFrom(stored) ? settleUnanswered(message) : message;
  return {
    ...loaded,
    metadata: { sentAt: stored.createdAt.getTime(), ...loaded.metadata },
  };
}

function loadedChatOf(
  row: ChatRow,
  sharing: ChatSharing,
  path: MessageRow[],
  tree: TreeNode[],
  viewer: UsageViewer,
): LoadedChat {
  const children = childrenByParent(tree);
  const messages = path.map((stored): LoadedMessage => {
    const siblingIds = children.get(stored.parentId) ?? [stored.id];
    return {
      message: redactMessage(withSentAt(stored), viewer),
      parentId: stored.parentId,
      status: stored.status,
      createdAt: stored.createdAt,
      siblingIds,
      siblingIndex: Math.max(0, siblingIds.indexOf(stored.id)),
      siblingCount: siblingIds.length,
    };
  });
  return {
    chat: summaryOf(row, sharing),
    messages,
    uiMessages: messages.map((loaded) => loaded.message),
    activeRunId: row.activeRunId,
    activeMessageId: row.activeMessageId,
    branchedFrom: null,
  };
}

/**
 * The newest descendant of `messageId`, following the newest child at every
 * level (itself when it has none). Bounded by the tree size, so a corrupt
 * cycle cannot loop forever.
 */
function newestLeafUnder(
  children: Map<string | null, string[]>,
  messageId: string,
): string {
  let leaf = messageId;
  const seen = new Set<string>();
  let next = children.get(leaf)?.at(-1);
  while (next && !seen.has(next)) {
    seen.add(next);
    leaf = next;
    next = children.get(leaf)?.at(-1);
  }
  return leaf;
}

/**
 * Read-only: an already authorised chat row loaded like `loadChat`, on the
 * branch through `throughMessageId` (as `selectBranch` would pick it, without
 * writing anything), or on the owner's selected branch when that is null or
 * not a message of this chat. Writes nothing: not `selected_leaf_id`, not
 * `last_read_at`. Only for `src/lib/admin/chats.ts`, which checks the owner
 * and records the admin's access first.
 */
export async function readChatBranch(
  row: ChatRow,
  throughMessageId: string | null,
  viewer: UsageViewer,
): Promise<LoadedChat & { throughMessageId: string | null }> {
  const tree = await chatTree(row.id);
  const target =
    throughMessageId && isUuid(throughMessageId)
      ? throughMessageId.toLowerCase()
      : null;
  const found = target !== null && tree.some((node) => node.id === target);
  const leaf = found
    ? newestLeafUnder(childrenByParent(tree), target)
    : row.selectedLeafId;
  const path = await messagePath(row.id, leaf);
  return {
    // The admin's view never learns whether the owner shared the chat.
    ...loadedChatOf(row, null, path, tree, viewer),
    throughMessageId: found ? target : null,
  };
}

// --- Changes ----------------------------------------------------------------------

async function updateOwned(
  userId: string,
  chatId: string,
  values: Partial<typeof chat.$inferInsert>,
): Promise<boolean> {
  if (!isUuid(chatId)) {
    return false;
  }
  const rows = await db
    .update(chat)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(chat.id, chatId.toLowerCase()), eq(chat.userId, userId)))
    .returning({ id: chat.id });
  return rows.length > 0;
}

export const MAX_TITLE_CHARS = 120;

export function renameChat(
  userId: string,
  chatId: string,
  title: string,
): Promise<boolean> {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_CHARS);
  return updateOwned(userId, chatId, {
    title: clean.length > 0 ? clean : null,
  });
}

export function setChatPinned(
  userId: string,
  chatId: string,
  pinned: boolean,
): Promise<boolean> {
  return updateOwned(userId, chatId, { pinnedAt: pinned ? new Date() : null });
}

export function setChatArchived(
  userId: string,
  chatId: string,
  archived: boolean,
): Promise<boolean> {
  return updateOwned(userId, chatId, {
    archivedAt: archived ? new Date() : null,
  });
}

/** The owner has seen the chat as it is now (clears `unread`). */
export function markChatRead(userId: string, chatId: string): Promise<boolean> {
  return updateOwned(userId, chatId, { lastReadAt: new Date() });
}

/**
 * Show the branch through `messageId` (a sibling the user switched to): the
 * selected leaf becomes its newest descendant, following the newest child
 * at every level.
 */
export async function selectBranch(
  userId: string,
  chatId: string,
  messageId: string,
): Promise<boolean> {
  if (!(isUuid(chatId) && isUuid(messageId))) {
    return false;
  }
  const row = await findOwnedChat(userId, chatId.toLowerCase());
  if (!row) {
    return false;
  }
  const tree = await chatTree(row.id);
  const target = messageId.toLowerCase();
  if (!tree.some((node) => node.id === target)) {
    return false;
  }
  const leaf = newestLeafUnder(childrenByParent(tree), target);
  return updateOwned(userId, row.id, { selectedLeafId: leaf });
}

/**
 * Delete the chat with all its messages, runs, usage and traces, its
 * attachments, and the workflow runtime's copy of its finished runs. A run
 * still streaming is stopped first.
 */
export async function deleteChat(
  userId: string,
  chatId: string,
): Promise<boolean> {
  if (!isUuid(chatId)) {
    return false;
  }
  const row = await findOwnedChat(userId, chatId.toLowerCase());
  if (!row) {
    return false;
  }
  if (row.activeRunId) {
    await resumeHook<ChatControl>(chatHookToken(row.id), {
      type: "stop",
      runId: row.activeRunId,
    }).catch(() => undefined);
  }
  const runs = await db
    .select({ id: run.id })
    .from(run)
    .where(eq(run.chatId, row.id));
  const deleted = await db
    .delete(chat)
    .where(and(eq(chat.id, row.id), eq(chat.userId, userId)))
    .returning({ id: chat.id });
  if (deleted.length === 0) {
    return false;
  }
  await deleteChatAttachments({ chatId: row.id, userId });
  await deleteWorkflowData(runs.map((entry) => entry.id));
  return true;
}

/**
 * Delete the workflow runtime's copy of finished runs (inputs, streamed
 * answers, tool payloads). A run still finishing is skipped and expires
 * with WORKFLOW_POSTGRES_DATA_RETENTION_DAYS. Best effort: a failure here
 * leaves the data to retention too.
 */
async function deleteWorkflowData(runIds: string[]) {
  for (let index = 0; index < runIds.length; index += 100) {
    const batch = runIds.slice(index, index + 100);
    try {
      await deleteRuns(batch);
    } catch (error) {
      log.error("[chat] could not delete workflow data", error);
    }
  }
}

// --- Run inspector -----------------------------------------------------------------

type RunRow = typeof run.$inferSelect;
type ModelCallRow = typeof modelCall.$inferSelect;
type ToolCallRow = typeof toolCall.$inferSelect;

function usd(nano: number | null): number | null {
  return nano === null ? null : nano / NANO_USD_PER_USD;
}

function modelStepStatus(call: ModelCallRow): RunStepStatus {
  if (call.status === "started") {
    return "running";
  }
  if (call.status === "interrupted") {
    return "interrupted";
  }
  if (!call.kept && call.purpose === "chat") {
    return "retried";
  }
  return call.finishReason === "error" ? "error" : "success";
}

function modelStep(call: ModelCallRow, origin: number): RunModelStep {
  const status = modelStepStatus(call);
  const step: RunModelStep = {
    type: "model",
    id: call.id,
    model:
      call.purpose === "chat"
        ? call.servedModelId
        : `${call.servedModelId} (${call.purpose})`,
    status,
    attempt: call.attempt,
    offsetMs: Math.max(0, call.startedAt.getTime() - origin),
    durationMs: call.latencyMs ?? undefined,
    inputTokens: call.inputNoCacheTokens,
    cacheReadTokens: call.cacheReadTokens,
    cacheWriteTokens: call.cacheWriteTokens,
    outputTokens: call.outputTokens,
    cost: usd(call.costNanoUsd),
  };
  if (call.status === "interrupted") {
    // Input counts arrive when the response starts; output never did.
    step.usage = call.totalTokens > 0 ? "partial" : "unknown";
  }
  if (call.timeToFirstTokenMs !== null) {
    step.timeToFirstTokenMs = call.timeToFirstTokenMs;
  }
  if (call.reasoningTokens !== null) {
    step.reasoningTokens = call.reasoningTokens;
  }
  if (call.finishReason) {
    step.finishReason = call.finishReason;
  }
  const requestId = call.providerRequestId ?? call.providerResponseId;
  if (requestId) {
    step.requestId = requestId;
  }
  return step;
}

const TOOL_STATUS: Record<ToolCallRow["status"], RunStepStatus> = {
  succeeded: "success",
  failed: "error",
  running: "running",
  "awaiting-approval": "running",
  "awaiting-input": "running",
  "input-available": "error",
  denied: "error",
  unanswered: "error",
};

type ChatTranslator = ReturnType<typeof getServerTranslator<"chat">>;

function toolStep(
  call: ToolCallRow,
  origin: number,
  t: ChatTranslator,
): RunToolStep {
  const step: RunToolStep = {
    type: "tool",
    id: call.id,
    name: call.toolName,
    status: TOOL_STATUS[call.status],
    attempt: Math.max(1, call.attempts),
    input: call.input,
  };
  const started = call.startedAt ?? call.createdAt;
  step.offsetMs = Math.max(0, started.getTime() - origin);
  if (call.durationMs !== null) {
    step.durationMs = call.durationMs;
  }
  if (call.output !== null) {
    step.output = call.output;
  }
  if (call.error) {
    step.error = call.error;
  } else if (call.status === "denied") {
    step.error = t("trace.denied");
  } else if (call.status === "awaiting-approval") {
    step.error = t("trace.awaitingApproval");
  } else if (call.status === "awaiting-input") {
    step.error = t("trace.awaitingInput");
  } else if (call.status === "unanswered") {
    step.error = t("trace.unanswered");
  } else if (call.status === "input-available") {
    step.error = t("trace.notRun");
  }
  return step;
}

function errorStep(
  row: RunRow,
  origin: number,
  t: ChatTranslator,
): RunModelStep | null {
  const error = row.error as (ChatErrorInfo & { detail?: string }) | null;
  if (!error || row.status === "refused") {
    return null;
  }
  return {
    type: "model",
    id: `${row.id}:error`,
    model: row.requestedModelId,
    status: "error",
    offsetMs: Math.max(0, (row.finishedAt ?? row.startedAt).getTime() - origin),
    // The kind's sentence in the viewer's language (the stored `message`
    // is the English one).
    error: error.kind ? chatErrorText(t, error) : error.message,
  };
}

async function traceOf(
  runs: RunRow[],
  locale: Locale,
): Promise<RunData | null> {
  const first = runs[0];
  if (!first) {
    return null;
  }
  const ids = runs.map((row) => row.id);
  const [calls, tools] = await Promise.all([
    db
      .select()
      .from(modelCall)
      .where(inArray(modelCall.runId, ids))
      .orderBy(asc(modelCall.startedAt)),
    db
      .select()
      .from(toolCall)
      .where(and(inArray(toolCall.runId, ids), sql`${toolCall.attempts} > 0`))
      .orderBy(asc(toolCall.createdAt)),
  ]);
  const origin = first.startedAt.getTime();
  const t = getServerTranslator(locale, "chat");
  const steps: RunStep[] = [
    ...calls.map((call) => modelStep(call, origin)),
    ...tools.map((call) => toolStep(call, origin, t)),
    ...runs
      .map((row) => errorStep(row, origin, t))
      .filter((step): step is RunModelStep => step !== null),
  ].sort((a, b) => (a.offsetMs ?? 0) - (b.offsetMs ?? 0));
  const lastChat = calls.filter((call) => call.purpose === "chat").at(-1);
  const unpriced = runs.some((row) => row.unpricedCalls > 0);
  const data: RunData = {
    requestedModel: runs.at(-1)?.requestedModelId,
    durationMs: runs.reduce((sum, row) => sum + (row.durationMs ?? 0), 0),
    totalTokens: runs.reduce((sum, row) => sum + row.totalTokens, 0),
    cost: unpriced
      ? null
      : usd(runs.reduce((sum, row) => sum + row.costNanoUsd, 0)),
    currency: "USD",
    steps,
  };
  const interrupted = calls.filter(
    (call) => call.status === "interrupted",
  ).length;
  if (interrupted > 0) {
    data.interruptedCalls = interrupted;
  }
  if (lastChat) {
    data.model = lastChat.servedModelId;
    if (lastChat.servedModelId === data.requestedModel) {
      data.requestedModel = undefined;
    }
  }
  return data;
}

/** One run's trace, shaped as the run inspector's `RunData`. */
export async function getRunTrace(
  userId: string,
  runId: string,
  locale: Locale,
): Promise<RunData | null> {
  const rows = await db
    .select()
    .from(run)
    .where(and(eq(run.id, runId), eq(run.userId, userId)));
  return traceOf(rows, locale);
}

/**
 * The trace of everything that wrote an assistant message (a run, plus the
 * run that continued it after a tool approval), as one `RunData`.
 */
export async function getMessageTrace(
  userId: string,
  messageId: string,
  locale: Locale,
): Promise<RunData | null> {
  if (!isUuid(messageId)) {
    return null;
  }
  const rows = await db
    .select()
    .from(run)
    .where(
      and(
        eq(run.assistantMessageId, messageId.toLowerCase()),
        eq(run.userId, userId),
      ),
    )
    .orderBy(asc(run.startedAt));
  return traceOf(rows, locale);
}

/**
 * `getMessageTrace` for a message of one chat of `userId`. The trace holds
 * tool inputs and outputs (conversation content): only
 * `src/lib/admin/chats.ts` calls this, after recording the access.
 */
export async function getChatMessageTrace(
  userId: string,
  chatId: string,
  messageId: string,
  locale: Locale,
): Promise<RunData | null> {
  if (!(isUuid(chatId) && isUuid(messageId))) {
    return null;
  }
  const rows = await db
    .select()
    .from(run)
    .where(
      and(
        eq(run.assistantMessageId, messageId.toLowerCase()),
        eq(run.chatId, chatId.toLowerCase()),
        eq(run.userId, userId),
      ),
    )
    .orderBy(asc(run.startedAt));
  return traceOf(rows, locale);
}

// --- Usage ----------------------------------------------------------------------------

export interface UsageTotals {
  inputTokens: number;
  inputNoCacheTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  /** Sum over priced calls, nano-dollars and dollars. */
  costNanoUsd: number;
  cost: number;
  modelCalls: number;
  /** Calls whose price was unknown (their tokens are counted). */
  unpricedCalls: number;
  /**
   * Calls cut off (stop, crash) before reporting usage. Their input is in
   * the totals when it was known; their output is not. (Dictation sessions
   * never count here: their cost is their measured time.)
   */
  interruptedCalls: number;
}

export interface UsageSummary {
  from: Date;
  to: Date;
  totals: UsageTotals;
  /** One row per UTC day with usage, oldest first (`day`: YYYY-MM-DD). */
  byDay: (UsageTotals & { day: string })[];
  /** One row per model that served calls, most expensive first. */
  byModel: (UsageTotals & { model: string })[];
  /**
   * What the calls were charged in credits, next to the provider's cost
   * (set by `getUsageSummary`; fixtures may leave it out).
   */
  credits?: UsageCredits;
  /**
   * What tools paid providers for (`tool_charge`), apart from the model
   * figures above: `totals`, `byDay` and `byModel` are model calls only.
   * Set by `getUsageSummary`; fixtures may leave it out.
   */
  tools?: ToolUsage;
}

export interface ToolUsage {
  /** Billed units (requests, or pages of a fetch). */
  units: number;
  costNanoUsd: number;
  creditMicros: number;
  /** One row per priced operation (`TOOL_PRICES`), most units first. */
  byOperation: {
    operation: string;
    units: number;
    costNanoUsd: number;
    creditMicros: number;
  }[];
}

export interface UsageCredits {
  /** Micro-credits charged (`model_call.credit_micros`). */
  creditMicros: number;
  /**
   * The estimated part of the charge basis (`estimated_cost_nano_usd`):
   * unpriced calls at a fallback price, stopped calls' estimated output.
   * Not in `totals.costNanoUsd`.
   */
  estimatedCostNanoUsd: number;
}

const sums = {
  inputTokens: sql<string>`coalesce(sum(${modelCall.inputTokens}), 0)`,
  inputNoCacheTokens: sql<string>`coalesce(sum(${modelCall.inputNoCacheTokens}), 0)`,
  cacheReadTokens: sql<string>`coalesce(sum(${modelCall.cacheReadTokens}), 0)`,
  cacheWriteTokens: sql<string>`coalesce(sum(${modelCall.cacheWriteTokens}), 0)`,
  outputTokens: sql<string>`coalesce(sum(${modelCall.outputTokens}), 0)`,
  reasoningTokens: sql<string>`coalesce(sum(${modelCall.reasoningTokens}), 0)`,
  totalTokens: sql<string>`coalesce(sum(${modelCall.totalTokens}), 0)`,
  costNanoUsd: sql<string>`coalesce(sum(${modelCall.costNanoUsd}), 0)`,
  modelCalls: sql<string>`count(*)`,
  unpricedCalls: sql<string>`count(*) filter (where ${modelCall.costNanoUsd} is null)`,
  // A dictation session settled by the next one is `interrupted` too, but
  // its cost is fully known (stream time), so it is no call of unknown usage.
  interruptedCalls: sql<string>`count(*) filter (where ${modelCall.status} = 'interrupted' and ${modelCall.purpose} not in ('dictation', 'transcription'))`,
};

function totalsOf(
  row: Record<keyof typeof sums, string> | undefined,
): UsageTotals {
  const number = (key: keyof typeof sums) => Number(row?.[key] ?? 0);
  return {
    inputTokens: number("inputTokens"),
    inputNoCacheTokens: number("inputNoCacheTokens"),
    cacheReadTokens: number("cacheReadTokens"),
    cacheWriteTokens: number("cacheWriteTokens"),
    outputTokens: number("outputTokens"),
    reasoningTokens: number("reasoningTokens"),
    totalTokens: number("totalTokens"),
    costNanoUsd: number("costNanoUsd"),
    cost: number("costNanoUsd") / NANO_USD_PER_USD,
    modelCalls: number("modelCalls"),
    unpricedCalls: number("unpricedCalls"),
    interruptedCalls: number("interruptedCalls"),
  };
}

function addTotals(a: UsageTotals | undefined, b: UsageTotals): UsageTotals {
  if (!a) {
    return b;
  }
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    inputNoCacheTokens: a.inputNoCacheTokens + b.inputNoCacheTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    reasoningTokens: a.reasoningTokens + b.reasoningTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costNanoUsd: a.costNanoUsd + b.costNanoUsd,
    cost: (a.costNanoUsd + b.costNanoUsd) / NANO_USD_PER_USD,
    modelCalls: a.modelCalls + b.modelCalls,
    unpricedCalls: a.unpricedCalls + b.unpricedCalls,
    interruptedCalls: a.interruptedCalls + b.interruptedCalls,
  };
}

/**
 * Whose usage: one user's, or every user's together. Usage is admin-only
 * (AGENTS.md, "Admin"): only `src/lib/admin/` calls these, after its admin
 * check.
 */
export type UsageScope = { userId: string } | { allUsers: true };

function scopeFilter(scope: UsageScope) {
  return "userId" in scope ? eq(modelCall.userId, scope.userId) : undefined;
}

/**
 * Model usage in `[from, to)` of one user or of everyone: every billed call
 * (answers, re-run calls, titles and dictation sessions), by UTC day and by
 * the model that served it (dictation as `soniox/stt-rt-v6`, no tokens).
 */
export async function getUsageSummary(
  scope: UsageScope,
  range: { from: Date; to: Date },
): Promise<UsageSummary> {
  const where = and(
    scopeFilter(scope),
    gte(modelCall.createdAt, range.from),
    lt(modelCall.createdAt, range.to),
  );
  // One scan, grouped by (day, model); the days, the models and the totals
  // are sums of those groups (every figure is additive). For every user
  // together this is millions of rows, so it is read once, and the day is
  // formatted once per group, not per row.
  const day = sql`(${modelCall.createdAt} at time zone 'UTC')::date`;
  const groups = await db
    .select({
      ...sums,
      creditMicros: sql<string>`coalesce(sum(${modelCall.creditMicros}), 0)`,
      estimatedCostNanoUsd: sql<string>`coalesce(sum(${modelCall.estimatedCostNanoUsd}), 0)`,
      day: sql<string>`to_char(${day}, 'YYYY-MM-DD')`,
      model: modelCall.servedModelId,
    })
    .from(modelCall)
    .where(where)
    .groupBy(day, modelCall.servedModelId);
  const byDay = new Map<string, UsageTotals>();
  const byModel = new Map<string, UsageTotals>();
  let totals = totalsOf(undefined);
  const credits: UsageCredits = { creditMicros: 0, estimatedCostNanoUsd: 0 };
  for (const group of groups) {
    credits.creditMicros += Number(group.creditMicros);
    credits.estimatedCostNanoUsd += Number(group.estimatedCostNanoUsd);
    const figures = totalsOf(group);
    byDay.set(group.day, addTotals(byDay.get(group.day), figures));
    byModel.set(group.model, addTotals(byModel.get(group.model), figures));
    totals = addTotals(totals, figures);
  }
  return {
    from: range.from,
    to: range.to,
    totals,
    tools: await toolUsage(scope, range),
    byDay: [...byDay]
      .map(([key, figures]) => ({ ...figures, day: key }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    byModel: [...byModel]
      .map(([key, figures]) => ({ ...figures, model: key }))
      .sort((a, b) => b.costNanoUsd - a.costNanoUsd),
    credits,
  };
}

/** Tool requests in `[from, to)`, by operation. */
async function toolUsage(
  scope: UsageScope,
  range: { from: Date; to: Date },
): Promise<ToolUsage> {
  const rows = await db
    .select({
      operation: toolCharge.operation,
      units: sql<string>`coalesce(sum(${toolCharge.units}), 0)`,
      costNanoUsd: sql<string>`coalesce(sum(${toolCharge.costNanoUsd}), 0)`,
      creditMicros: sql<string>`coalesce(sum(${toolCharge.creditMicros}), 0)`,
    })
    .from(toolCharge)
    .where(
      and(
        "userId" in scope ? eq(toolCharge.userId, scope.userId) : undefined,
        gte(toolCharge.createdAt, range.from),
        lt(toolCharge.createdAt, range.to),
      ),
    )
    .groupBy(toolCharge.operation);
  const byOperation = rows
    .map((row) => ({
      operation: row.operation,
      units: Number(row.units),
      costNanoUsd: Number(row.costNanoUsd),
      creditMicros: Number(row.creditMicros),
    }))
    .sort((a, b) => b.units - a.units);
  return {
    units: byOperation.reduce((sum, row) => sum + row.units, 0),
    costNanoUsd: byOperation.reduce((sum, row) => sum + row.costNanoUsd, 0),
    creditMicros: byOperation.reduce((sum, row) => sum + row.creditMicros, 0),
    byOperation,
  };
}

export interface TodaySpend {
  /** Recorded spend since UTC midnight (model calls and tool requests). */
  spentNanoUsd: number;
  modelCalls: number;
  /** Calls today whose price was unknown (not in `spentNanoUsd`). */
  unpricedCalls: number;
}

/**
 * Spend in the current UTC day: every billed call since UTC midnight, of
 * one user or of everyone.
 */
export async function getTodaySpend(
  scope: UsageScope,
  now = new Date(),
): Promise<TodaySpend> {
  const dayStart = utcDayStart(now);
  const [[row], [spent]] = await Promise.all([
    db
      .select({
        modelCalls: sums.modelCalls,
        unpricedCalls: sums.unpricedCalls,
      })
      .from(modelCall)
      .where(and(scopeFilter(scope), gte(modelCall.createdAt, dayStart))),
    db
      .select({
        costNanoUsd: sql<string>`coalesce(sum(${charge.costNanoUsd}), 0)`,
      })
      .from(charge)
      .where(
        and(
          "userId" in scope ? eq(charge.userId, scope.userId) : undefined,
          gte(charge.createdAt, dayStart),
        ),
      ),
  ]);
  return {
    spentNanoUsd: Number(spent?.costNanoUsd ?? 0),
    modelCalls: Number(row?.modelCalls ?? 0),
    unpricedCalls: Number(row?.unpricedCalls ?? 0),
  };
}

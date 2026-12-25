import "server-only";
import { and, eq } from "drizzle-orm";
import { start } from "workflow/api";
import { z } from "zod";
import { db } from "@/db/client";
import { chat, message, run, turnStart } from "@/db/schema/chat";
import { type Effort, storedModelId } from "@/lib/ai/models";
import { reportRefusal } from "@/lib/analytics/chat";
import { trackFeature } from "@/lib/analytics/server";
import type { SessionUser } from "@/lib/auth/session";
import { connectionsEnabled } from "@/lib/connections/config";
import { isRatableStatus } from "@/lib/feedback/types";
import { mcpServersEnabled } from "@/lib/mcp/config";
import { hasEnabledServer } from "@/lib/mcp/store";
import { isMemoryEnabled } from "@/lib/memory/store";
import { type CompactChatInput, compactChat } from "@/workflows/compact-chat";
import {
  claimTurnStart,
  findOwnedChat,
  messagePath,
  releaseTurnStart,
  toUIMessage,
} from "./chat-store";
import { afterCompaction, canCompactAfter } from "./compaction";
import { latestCompaction } from "./compaction-store";
import { toModelHistory } from "./history";
import { readJsonBody } from "./http";
import { usageBaseOf } from "./metadata";
import {
  afterPreviousRun,
  cacheIsWarm,
  checkAttachmentBudget,
  checkLimits,
  modelSpec,
  PlanError,
  refuse,
  startRun,
  stopQuietly,
  withFreshPlan,
} from "./start-turn";
import { type ChatMessageMetadata, isFullUsage } from "./types";

/*
 * "Compact now" (`POST /api/chat/<id>/compact`): the user has the
 * conversation summarized for the model without sending a message.
 *
 * It is a run of its own (`src/workflows/compact-chat.ts`, trigger
 * `compact`) with the chat's hook token, so it and an answer exclude each
 * other, and stop, reconnect and crash recovery are an answer's. It writes
 * no message: the summary is stored for the chat's latest answer and covers
 * everything through it, and what the call cost is added to that answer.
 * The next user message starts from it (`withCompaction`, `start-turn.ts`).
 *
 * Everything is decided here, from the database: the browser only names the
 * answer it saw last, so a chat that moved on elsewhere is refused. The
 * model is the chat's own (its latest turn's), whose prompt cache holds the
 * conversation.
 */

const MAX_BODY_BYTES = 1024;
const UUID = z.uuid();
const requestSchema = z.object({ messageId: UUID });

type Chat = typeof chat.$inferSelect;

async function readMessageId(request: Request): Promise<string> {
  const raw = await readJsonBody(request, MAX_BODY_BYTES).catch(() => null);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    refuse("invalid-request", "invalidRequest");
  }
  return parsed.data.messageId.toLowerCase();
}

/** What the run summarizes, or a refusal when it makes no sense now. */
async function planCompaction(
  user: SessionUser,
  existing: Chat,
  messageId: string,
) {
  const path = await messagePath(existing.id, existing.selectedLeafId);
  const history = path.map(toUIMessage);
  const answer = history.at(-1);
  if (
    answer?.id !== messageId ||
    // An answer the user moved on from instead of answering says so in its
    // metadata only; one still waiting or streaming, in its row.
    !isRatableStatus(path.at(-1)?.status) ||
    !canCompactAfter(answer)
  ) {
    refuse("invalid-request", "cannotCompact");
  }
  const compaction = await latestCompaction(existing.id, history);
  const kept = afterCompaction(history, compaction);
  if (kept.length === 0) {
    refuse("invalid-request", "cannotCompact");
  }
  await checkAttachmentBudget(user, { history, compaction });
  const input: CompactChatInput = {
    chatId: existing.id,
    messageId,
    messages: await toModelHistory(history, { compaction }),
    model: modelSpec(user.id, storedModelId(existing.modelId), "compaction"),
    effort: existing.effort as Effort,
    // As the next turn will decide them: the summary is bound to its prompt.
    connections: connectionsEnabled(),
    memory: await isMemoryEnabled(user.id),
    servers: mcpServersEnabled() && (await hasEnabledServer(user.id)),
    warmCache: await cacheIsWarm(existing.id, kept),
  };
  return input;
}

/**
 * The run's row, now that it exists; false when the chat moved on. Checked
 * again under the chat's lock, where nothing else can start: the answer is
 * still the latest and has no summary, and its cost so far is read here.
 */
async function recordCompaction(
  user: SessionUser,
  runId: string,
  claimId: string,
  input: CompactChatInput,
): Promise<boolean> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ leafId: chat.selectedLeafId })
      .from(chat)
      .where(and(eq(chat.id, input.chatId), eq(chat.userId, user.id)))
      .for("update");
    const [answer] = await tx
      .select({ role: message.role, metadata: message.metadata })
      .from(message)
      .where(eq(message.id, input.messageId));
    const metadata = answer?.metadata as ChatMessageMetadata | undefined;
    if (
      !answer ||
      owned?.leafId !== input.messageId ||
      !canCompactAfter({ role: answer.role, metadata })
    ) {
      return false;
    }
    const usage = metadata?.usage;
    const base = usageBaseOf(isFullUsage(usage) ? usage : undefined);
    await tx.insert(run).values({
      id: runId,
      chatId: input.chatId,
      userId: user.id,
      assistantMessageId: input.messageId,
      trigger: "compact",
      requestedModelId: input.model.modelId,
      effort: input.effort,
      messageUsageBase: base as Record<string, unknown> | null,
      creditExempt: user.isAdmin,
      startedAt: now,
    });
    await tx.delete(turnStart).where(eq(turnStart.id, claimId));
    // Not `activeMessageId`: the answer is not being written. Nor
    // `lastMessageAt`: there is no new message.
    await tx
      .update(chat)
      .set({ activeRunId: runId, activeMessageId: null, updatedAt: now })
      .where(eq(chat.id, input.chatId));
    return true;
  });
}

async function startCompactionOrRefuse(
  request: Request,
  user: SessionUser,
  chatId: string,
): Promise<Response> {
  const messageId = await readMessageId(request);
  const found = UUID.safeParse(chatId).success
    ? await findOwnedChat(user.id, chatId.toLowerCase())
    : null;
  if (!found) {
    refuse("not-found", "chatNotFound");
  }
  const refused = await checkLimits(user);
  if (refused) {
    return refused;
  }
  return withFreshPlan(() => planAndStart(user, found.id, messageId));
}

/** One attempt, from the chat as it is now. */
async function planAndStart(
  user: SessionUser,
  chatId: string,
  messageId: string,
): Promise<Response> {
  const found = await findOwnedChat(user.id, chatId);
  if (!found) {
    refuse("not-found", "chatNotFound");
  }
  const existing = await afterPreviousRun(user.id, found);
  const input = await planCompaction(user, existing, messageId);
  const claimId = await claimTurnStart(user.id);
  if (!claimId) {
    refuse("concurrency-limit", "concurrencyLimit");
  }
  let recorded = false;
  let runId: string | null = null;
  try {
    const started = await startRun(existing.id, (options) =>
      start(compactChat, [input], options),
    );
    runId = started.runId;
    recorded = await recordCompaction(user, runId, claimId, input);
    if (!recorded) {
      refuse("invalid-request", "cannotCompact");
    }
  } finally {
    if (!recorded) {
      if (runId) {
        stopQuietly(existing.id, runId);
      }
      await releaseTurnStart(claimId);
    }
  }
  trackFeature(user.id, "compact");
  return Response.json(
    { runId },
    { status: 202, headers: { "Cache-Control": "no-store" } },
  );
}

export async function startCompaction(
  request: Request,
  user: SessionUser,
  chatId: string,
): Promise<Response> {
  try {
    const response = await startCompactionOrRefuse(request, user, chatId);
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

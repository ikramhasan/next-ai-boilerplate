import "server-only";
import { z } from "zod";
import {
  deleteChat,
  markChatRead,
  renameChat,
  selectBranch,
  setChatArchived,
  setChatPinned,
} from "@/lib/ai/chat/data";
import { CHAT_EDIT_RATE_LIMIT } from "@/lib/ai/limits";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import {
  type MutationResult,
  type SyncMutation,
  syncMutationSchema,
} from "@/lib/sync/protocol";
import { hasChatTombstone, type SyncViewer } from "./feed";

/*
 * A replica's queued edits (`POST /api/sync/mutations`), the only way the
 * UI renames, pins, archives, deletes, marks read or switches a branch:
 * applied in order with the chat data functions' ownership checks and the
 * chat edit rate limit. The user is the session's; the edit names only a
 * chat, which must be theirs.
 */

const withId = z.object({ id: z.uuid() });

/** Whether the edit counts against the chat edit limit (reading does not). */
function isRateLimited(mutation: SyncMutation): boolean {
  return mutation.name !== "chat.read";
}

async function apply(
  user: SyncViewer,
  mutation: SyncMutation,
): Promise<boolean> {
  switch (mutation.name) {
    case "chat.rename":
      return renameChat(user.id, mutation.args.chatId, mutation.args.title);
    case "chat.pin":
      return setChatPinned(user.id, mutation.args.chatId, mutation.args.pinned);
    case "chat.archive":
      return setChatArchived(
        user.id,
        mutation.args.chatId,
        mutation.args.archived,
      );
    case "chat.read":
      return markChatRead(user.id, mutation.args.chatId);
    case "chat.branch":
      return selectBranch(
        user.id,
        mutation.args.chatId,
        mutation.args.messageId,
      );
    case "chat.delete":
      // Sent again after its answer was lost: the chat is already gone.
      return (
        (await deleteChat(user.id, mutation.args.chatId)) ||
        hasChatTombstone(user.id, mutation.args.chatId.toLowerCase())
      );
  }
}

/**
 * One result per edit, in order. A malformed edit with an id is `invalid`
 * (without one it cannot be answered and is skipped); the first edit over
 * the rate limit is `rate-limited`, and nothing after it is applied.
 */
export async function applyMutations(
  user: SyncViewer,
  rawMutations: unknown[],
): Promise<MutationResult[]> {
  const results: MutationResult[] = [];
  for (const raw of rawMutations) {
    const parsed = syncMutationSchema.safeParse(raw);
    if (!parsed.success) {
      const named = withId.safeParse(raw);
      if (named.success) {
        results.push({ id: named.data.id, ok: false, code: "invalid" });
      }
      continue;
    }
    const mutation = parsed.data;
    if (isRateLimited(mutation)) {
      const limit = await consumeRateLimit(
        `action:chat-edit:${user.id}`,
        CHAT_EDIT_RATE_LIMIT,
      );
      if (!limit.allowed) {
        results.push({ id: mutation.id, ok: false, code: "rate-limited" });
        return results;
      }
    }
    results.push(
      (await apply(user, mutation))
        ? { id: mutation.id, ok: true }
        : { id: mutation.id, ok: false, code: "not-found" },
    );
  }
  return results;
}

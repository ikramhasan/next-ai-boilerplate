import "server-only";
import { z } from "zod";
import { loadChat } from "@/lib/ai/chat/data";
import type { SessionUser } from "@/lib/auth/session";
import { branchesOf } from "@/lib/chat-ui/chat-snapshot";
import { getChatFeedback } from "@/lib/feedback/store";
import type { ChatBody } from "@/lib/sync/protocol";
import { readChatVersions, toSyncChat } from "./feed";

/*
 * One chat's content as a replica keeps it (`ChatBody`): what
 * `GET /api/chats/<id>` answers and what the chat page's server render
 * seeds. Someone else's chat, a malformed id and a missing chat are all
 * `null`.
 */

const chatIdSchema = z.uuid();

export async function loadChatBody(
  user: Pick<SessionUser, "id" | "isAdmin">,
  rawChatId: string,
): Promise<ChatBody | null> {
  const parsed = chatIdSchema.safeParse(rawChatId);
  if (!parsed.success) {
    return null;
  }
  const chatId = parsed.data.toLowerCase();
  // The versions first: content read after them is at least as new, so a
  // replica never files older content under a newer version.
  const versions = await readChatVersions(user.id, chatId);
  const loaded = await loadChat(user.id, chatId, { showUsage: user.isAdmin });
  if (!loaded) {
    return null;
  }
  return {
    chat: toSyncChat(loaded.chat, versions),
    messages: loaded.uiMessages,
    activeRunId: loaded.activeRunId,
    branches: branchesOf(loaded.messages),
    feedback: await getChatFeedback(user.id, loaded.chat.id),
    branchedFrom: loaded.branchedFrom,
  };
}

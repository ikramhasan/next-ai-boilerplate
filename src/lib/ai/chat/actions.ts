"use server";

import { z } from "zod";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import {
  deleteChat,
  MAX_TITLE_CHARS,
  markChatRead,
  renameChat,
  selectBranch,
  setChatArchived,
  setChatPinned,
} from "./data";

/*
 * Server actions for the chat UI. Each validates its input, uses the
 * session's user (never an id from the client), and answers
 * `ActionResult<null>`; an unknown chat, or someone else's, is a 400 "Chat
 * not found." (`chat.refusals.chatNotFound`) like any other bad input.
 */

const chatId = z.uuid();
const RATE = { name: "chat-edit", window: 60, max: 120 } as const;

function found(ok: boolean): null {
  if (!ok) {
    throw new ActionError(400, "chat.refusals.chatNotFound");
  }
  return null;
}

export async function renameChatAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId, title: z.string().max(MAX_TITLE_CHARS * 2) }),
    input,
    async (data, user) =>
      found(await renameChat(user.id, data.chatId, data.title)),
    { rateLimit: RATE },
  );
}

export async function pinChatAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId, pinned: z.boolean() }),
    input,
    async (data, user) =>
      found(await setChatPinned(user.id, data.chatId, data.pinned)),
    { rateLimit: RATE },
  );
}

export async function archiveChatAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId, archived: z.boolean() }),
    input,
    async (data, user) =>
      found(await setChatArchived(user.id, data.chatId, data.archived)),
    { rateLimit: RATE },
  );
}

export async function deleteChatAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId }),
    input,
    async (data, user) => found(await deleteChat(user.id, data.chatId)),
    { rateLimit: RATE },
  );
}

export async function markChatReadAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(z.object({ chatId }), input, async (data, user) =>
    found(await markChatRead(user.id, data.chatId)),
  );
}

export async function selectBranchAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId, messageId: z.uuid() }),
    input,
    async (data, user) =>
      found(await selectBranch(user.id, data.chatId, data.messageId)),
    { rateLimit: RATE },
  );
}

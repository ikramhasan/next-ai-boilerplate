"use server";

import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { getRequestLocale } from "@/i18n/server";
import { trackFeature } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { MAX_INVITES_PER_REQUEST } from "./limits";
import {
  inviteToShare,
  removeShareRecipient,
  ShareError,
  setSharePublic,
  stopSharing,
  updateShareSnapshot,
} from "./owner";
import type { ChatShareState } from "./types";

/*
 * Server actions of the share dialog. Each validates its input, uses the
 * session's user (never an id from the client), and answers with the share
 * as it is after the change (`null`: the chat is not shared). An unknown
 * chat, or someone else's, is a 400 "Chat not found." like the chat's own
 * actions; refusals are sentences safe to show (`ShareError`).
 */

const chatId = z.uuid();
const email = z
  .email(messageKey("auth.errors.invalidEmail"))
  .max(254, messageKey("auth.errors.invalidEmail"));
const RATE = { name: "share-edit", window: 60, max: 60 } as const;

/** Run an owner function, turning its refusals into user-facing errors. */
async function refusals<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ShareError) {
      throw new ActionError(
        error.code === "rate-limited" ? 429 : 400,
        error.key,
        error.values,
      );
    }
    throw error;
  }
}

/**
 * Invite people by email (sharing the chat if it is not shared yet).
 * `failed`: addresses that were added but whose invitation email could not
 * be sent; they have access, so the owner can send them the link.
 */
export async function shareChatWithPeopleAction(
  input: unknown,
): Promise<ActionResult<{ share: ChatShareState; failed: string[] }>> {
  return runAction(
    z.object({
      chatId,
      emails: z
        .array(email)
        .min(1, messageKey("sharing.errors.noEmails"))
        // A bound on the work; past `MAX_INVITES_PER_REQUEST` the handler
        // says how many fit (zod messages carry no arguments).
        .max(MAX_INVITES_PER_REQUEST * 10),
    }),
    input,
    async (data, user) => {
      if (data.emails.length > MAX_INVITES_PER_REQUEST) {
        throw new ActionError(400, "sharing.errors.tooManyInvites", {
          max: MAX_INVITES_PER_REQUEST,
        });
      }
      // The sharer's browser language: the invitation's language when the
      // sharer's account has none saved (`inviteToShare`).
      const requestLocale = await getRequestLocale();
      const invited = await refusals(() =>
        inviteToShare(user, data.chatId, data.emails, requestLocale),
      );
      trackFeature(user.id, "share");
      return invited;
    },
    { rateLimit: RATE },
  );
}

export async function removeShareRecipientAction(
  input: unknown,
): Promise<ActionResult<ChatShareState | null>> {
  return runAction(
    z.object({ chatId, email }),
    input,
    (data, user) =>
      refusals(() => removeShareRecipient(user.id, data.chatId, data.email)),
    { rateLimit: RATE },
  );
}

/** Anyone with the link (`true`; shares the chat if needed) or invited only. */
export async function setSharePublicAction(
  input: unknown,
): Promise<ActionResult<ChatShareState | null>> {
  return runAction(
    z.object({ chatId, isPublic: z.boolean() }),
    input,
    async (data, user) => {
      const share = await refusals(() =>
        setSharePublic(user.id, data.chatId, data.isPublic),
      );
      if (data.isPublic) {
        trackFeature(user.id, "share");
      }
      return share;
    },
    { rateLimit: RATE },
  );
}

/** Show viewers the chat as it is now. */
export async function updateShareSnapshotAction(
  input: unknown,
): Promise<ActionResult<ChatShareState>> {
  return runAction(
    z.object({ chatId }),
    input,
    (data, user) => refusals(() => updateShareSnapshot(user.id, data.chatId)),
    { rateLimit: RATE },
  );
}

/** Stop sharing: the link stops working; sharing again makes a new one. */
export async function stopSharingAction(
  input: unknown,
): Promise<ActionResult<null>> {
  return runAction(
    z.object({ chatId }),
    input,
    async (data, user) => {
      if (!(await refusals(() => stopSharing(user.id, data.chatId)))) {
        throw new ActionError(400, "sharing.errors.notFound");
      }
      return null;
    },
    { rateLimit: RATE },
  );
}

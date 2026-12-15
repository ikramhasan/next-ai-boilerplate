import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { toolEffect } from "@/db/schema/chat";
import { env } from "@/env";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { sendEmail } from "@/lib/email/send";
import { noteToSelfTemplate } from "@/lib/email/templates";
import type { SendNoteOutput } from "./schemas";

/**
 * Send the note at most once per tool call id.
 *
 * 1. Look for a finished effect with this key: return its result.
 * 2. Claim the key (`started`), send, then record `done` with the result.
 *
 * A crash between sending and recording means the next execution sends
 * again (SMTP has no transactions); both copies share one Message-ID built
 * from the tool call id, so mail clients show one message. Every other
 * repeat (a replayed step, a retry after the record) sends nothing.
 */
export async function sendNoteOnce(input: {
  userId: string;
  toolCallId: string;
  subject: string;
  body: string;
}): Promise<SendNoteOutput> {
  const key = `sendNoteToSelf:${input.toolCallId}`;
  const [existing] = await db
    .select({ status: toolEffect.status, result: toolEffect.result })
    .from(toolEffect)
    .where(and(eq(toolEffect.key, key), eq(toolEffect.userId, input.userId)));
  if (existing?.status === "done") {
    return existing.result as SendNoteOutput;
  }
  const [owner] = await db
    .select({ email: user.email, locale: user.locale })
    .from(user)
    .where(eq(user.id, input.userId));
  if (!owner) {
    throw new Error("The user no longer exists.");
  }
  await db
    .insert(toolEffect)
    .values({
      key,
      userId: input.userId,
      toolName: "sendNoteToSelf",
      status: "started",
    })
    .onConflictDoNothing({ target: toolEffect.key });

  const domain = new URL(env.BETTER_AUTH_URL).hostname || "localhost";
  await sendEmail(
    owner.email,
    noteToSelfTemplate({
      subject: input.subject,
      body: input.body,
      // The account's language; the browser's is unknown in a tool step.
      locale: isLocale(owner.locale) ? owner.locale : DEFAULT_LOCALE,
    }),
    { messageId: `<note-${input.toolCallId}@${domain}>` },
  );
  const result: SendNoteOutput = {
    sent: true,
    to: owner.email,
    sentAt: new Date().toISOString(),
  };
  await db
    .update(toolEffect)
    .set({ status: "done", result })
    .where(eq(toolEffect.key, key));
  return result;
}

import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { sendEmail } from "@/lib/email/send";
import { shareRemovedTemplate } from "@/lib/email/templates";

/**
 * Tell the owner that their chat's link was taken down, naming the chat and
 * nothing about any report. Here, not in `src/lib/admin/`: the chat's title
 * goes to its owner and never to the admin who acted.
 */
export async function sendShareRemovedNotice(
  chatId: string,
  /** Links of chats branched off it went down as well. */
  withBranches: boolean,
): Promise<void> {
  const [row] = await db
    .select({ title: chat.title, email: user.email, locale: user.locale })
    .from(chatShare)
    .innerJoin(chat, eq(chat.id, chatShare.chatId))
    .innerJoin(user, eq(user.id, chatShare.userId))
    .where(and(eq(chatShare.chatId, chatId), isNotNull(chatShare.takenDownAt)));
  if (!row) {
    return;
  }
  await sendEmail(
    row.email,
    shareRemovedTemplate({
      chatTitle: row.title,
      withBranches,
      locale: isLocale(row.locale) ? row.locale : DEFAULT_LOCALE,
    }),
  );
}

import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { isLocale, type Locale } from "@/i18n/config";

/**
 * The language `userId` saved on their account (`user.locale`, written by
 * `setLocale`), or null when they never chose one or it is not a language
 * the app has. Pass the session user's id only.
 */
export async function getUserLocale(userId: string): Promise<Locale | null> {
  const [row] = await db
    .select({ locale: user.locale })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return isLocale(row?.locale) ? row.locale : null;
}

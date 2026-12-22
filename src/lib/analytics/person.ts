import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { log } from "@/lib/log";
import { analyticsClient, setPerson } from "./server";

/**
 * Tell the provider who a user is: their address, language and sign-up
 * date. At every sign-in, and when the address moves. The plan is set by
 * billing's own events (`src/lib/billing/analytics.ts`). Never throws.
 */
export async function describePerson(userId: string): Promise<void> {
  if (!analyticsClient()) {
    return;
  }
  try {
    const [row] = await db
      .select({
        email: user.email,
        locale: user.locale,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(eq(user.id, userId));
    if (row) {
      setPerson(
        userId,
        { email: row.email, locale: row.locale },
        { signed_up_at: row.createdAt.toISOString() },
      );
    }
  } catch (error) {
    log.warn("[analytics] could not describe a person", error);
  }
}

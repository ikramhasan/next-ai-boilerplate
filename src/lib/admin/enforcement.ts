import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appSetting, userBan, userLimit } from "@/db/schema/admin";
import {
  DAILY_SPEND_CAP_NANO_USD,
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
} from "@/lib/ai/limits";
import { isBanActive } from "@/lib/auth/admin-status";

/*
 * What the rest of the app reads of the admin's decisions: bans, the
 * per-user spend cap and the app switches. Read from Postgres on every
 * call (no cache), so a change applies to the very next request. Read-only:
 * the writes are in `src/lib/admin/actions.ts`.
 */

export interface AppSettings {
  signupsEnabled: boolean;
  chatEnabled: boolean;
  /** The markup in force (basis points): the admin's value or the default. */
  creditMarkupBps: number;
  /** The sign-up grant in force (micro-credits): the admin's or the default. */
  signupCreditMicros: number;
  /** What an admin set; null means "the default from limits.ts". */
  creditMarkupBpsSetting: number | null;
  signupCreditMicrosSetting: number | null;
  updatedAt: Date | null;
  updatedBy: string | null;
}

/** The app switches; every switch is on until an admin turns it off. */
export async function readAppSettings(): Promise<AppSettings> {
  const [row] = await db
    .select({
      signupsEnabled: appSetting.signupsEnabled,
      chatEnabled: appSetting.chatEnabled,
      creditMarkupBps: appSetting.creditMarkupBps,
      signupCreditMicros: appSetting.signupCreditMicros,
      updatedAt: appSetting.updatedAt,
      updatedBy: appSetting.updatedBy,
    })
    .from(appSetting)
    .where(eq(appSetting.id, true));
  return {
    signupsEnabled: row?.signupsEnabled ?? true,
    chatEnabled: row?.chatEnabled ?? true,
    creditMarkupBps: row?.creditMarkupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
    signupCreditMicros: row?.signupCreditMicros ?? DEFAULT_SIGNUP_CREDIT_MICROS,
    creditMarkupBpsSetting: row?.creditMarkupBps ?? null,
    signupCreditMicrosSetting: row?.signupCreditMicros ?? null,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

/** The user's active ban, or null (an expired ban is no ban). */
async function activeBan(
  userId: string,
  now: Date = new Date(),
): Promise<{ reason: string; expiresAt: Date | null } | null> {
  const [row] = await db
    .select({ reason: userBan.reason, expiresAt: userBan.expiresAt })
    .from(userBan)
    .where(eq(userBan.userId, userId));
  return row && isBanActive(row, now) ? row : null;
}

export async function isUserBanned(userId: string): Promise<boolean> {
  return (await activeBan(userId)) !== null;
}

/**
 * The user's daily spend cap in nano-dollars: their override when an admin
 * set one (0: no spending at all), else `DAILY_SPEND_CAP_NANO_USD`.
 */
export async function dailySpendCapFor(userId: string): Promise<number> {
  const [row] = await db
    .select({ cap: userLimit.dailySpendCapNanoUsd })
    .from(userLimit)
    .where(eq(userLimit.userId, userId));
  return row?.cap ?? DAILY_SPEND_CAP_NANO_USD;
}

/** The user-facing reasons, shared by every place that refuses. */
export const ACCOUNT_SUSPENDED_MESSAGE =
  "This account is suspended. Contact support if you think this is a mistake.";
export const SIGNUPS_CLOSED_MESSAGE =
  "Sign-ups are closed right now. Try again later.";
export const CHAT_PAUSED_MESSAGE = "Chat is paused right now. Try again later.";

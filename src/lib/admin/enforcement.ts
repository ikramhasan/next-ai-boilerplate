import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appSetting, userBan } from "@/db/schema/admin";
import {
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
} from "@/lib/ai/limits";
import { isBanActive } from "@/lib/auth/admin-status";
import {
  NO_REFERRAL_TERMS_SET,
  type ReferralTerms,
  type ReferralTermsSetting,
  referralTermsOf,
} from "@/lib/referrals/limits";

/*
 * What the rest of the app reads of the admin's decisions: bans and the
 * app switches. Read from Postgres on every call (no cache), so a change
 * applies to the very next request. Read-only: the writes are in
 * `src/lib/admin/actions.ts`.
 */

export interface AppSettings {
  signupsEnabled: boolean;
  chatEnabled: boolean;
  /** "Anyone with the link" shares open for anyone (`src/lib/sharing/`). */
  publicLinksEnabled: boolean;
  /** The markup in force (basis points): the admin's value or the default. */
  creditMarkupBps: number;
  /** The sign-up grant in force (micro-credits): the admin's or the default. */
  signupCreditMicros: number;
  /** Invite links and codes work (with billing on, `referralsEnabled`). */
  referralsEnabled: boolean;
  /** Referral terms in force: the admin's values or the defaults. */
  referralTerms: ReferralTerms;
  /** What an admin set; null fields mean the default. */
  referralTermsSetting: ReferralTermsSetting;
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
      publicLinksEnabled: appSetting.publicLinksEnabled,
      creditMarkupBps: appSetting.creditMarkupBps,
      signupCreditMicros: appSetting.signupCreditMicros,
      referralsEnabled: appSetting.referralsEnabled,
      terms: {
        referrerRewardMicros: appSetting.referrerRewardMicros,
        inviteeRewardMicros: appSetting.inviteeRewardMicros,
        holdDays: appSetting.referralHoldDays,
        monthlyCap: appSetting.referralMonthlyCap,
      },
      updatedAt: appSetting.updatedAt,
      updatedBy: appSetting.updatedBy,
    })
    .from(appSetting)
    .where(eq(appSetting.id, true));
  const terms = row?.terms ?? NO_REFERRAL_TERMS_SET;
  return {
    signupsEnabled: row?.signupsEnabled ?? true,
    chatEnabled: row?.chatEnabled ?? true,
    publicLinksEnabled: row?.publicLinksEnabled ?? true,
    creditMarkupBps: row?.creditMarkupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
    signupCreditMicros: row?.signupCreditMicros ?? DEFAULT_SIGNUP_CREDIT_MICROS,
    referralsEnabled: row?.referralsEnabled ?? true,
    referralTerms: referralTermsOf(terms),
    referralTermsSetting: terms,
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

/** The user-facing reasons, shared by every place that refuses. */
export const ACCOUNT_SUSPENDED_MESSAGE =
  "This account is suspended. Contact support if you think this is a mistake.";
export const SIGNUPS_CLOSED_MESSAGE =
  "Sign-ups are closed right now. Try again later.";

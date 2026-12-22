import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";

/* Referral defaults and bounds (AGENTS.md "Referrals"). Client-safe. */

/** What an admin can change; whoever joins keeps the terms of that day. */
export interface ReferralTerms {
  /** Credits the inviter gets when the invited person first subscribes. */
  referrerRewardMicros: number;
  /** Credits the invited person gets then. */
  inviteeRewardMicros: number;
  /** Days the inviter's credits wait, in case the payment is returned. */
  holdDays: number;
  /** Rewards per inviter in 30 days; the next ones wait for an admin. */
  monthlyCap: number;
}

export const DEFAULT_REFERRAL_TERMS: ReferralTerms = {
  referrerRewardMicros: 500 * MICRO_CREDITS_PER_CREDIT,
  inviteeRewardMicros: 500 * MICRO_CREDITS_PER_CREDIT,
  holdDays: 7,
  monthlyCap: 20,
};

/** Whole credits per side, days and rewards an admin may set at most. */
export const MAX_REFERRAL_CREDITS = 100_000;
export const MAX_REFERRAL_HOLD_DAYS = 90;
export const MAX_REFERRAL_MONTHLY_CAP = 10_000;

/** Codes one client may look up: far above real use, useless for guessing. */
export const REFERRAL_LOOKUPS_PER_IP = { window: 60, max: 60 };

/** An inviter's name as strangers see it: enough for a name, not an advert. */
export const MAX_REFERRER_NAME_CHARS = 30;

/** Invitation emails one user may send a day. */
export const REFERRAL_INVITES_PER_DAY = { window: 24 * 60 * 60, max: 20 };

/** Invitation emails one mailbox gets a week, whoever sends them. */
export const REFERRAL_INVITES_PER_MAILBOX = {
  window: 7 * 24 * 60 * 60,
  max: 2,
};

/** How long after signing up a code can still be entered. */
export const REFERRAL_CLAIM_DAYS = 7;

/** The newest people an inviter's page lists. */
export const REFERRAL_LIST_LIMIT = 200;

/** Terms as an admin set them; null fields mean the default. */
export type ReferralTermsSetting = {
  [K in keyof ReferralTerms]: number | null;
};

export const NO_REFERRAL_TERMS_SET: ReferralTermsSetting = {
  referrerRewardMicros: null,
  inviteeRewardMicros: null,
  holdDays: null,
  monthlyCap: null,
};

/** The terms in force. */
export function referralTermsOf(setting: ReferralTermsSetting): ReferralTerms {
  const defaults = DEFAULT_REFERRAL_TERMS;
  return {
    referrerRewardMicros:
      setting.referrerRewardMicros ?? defaults.referrerRewardMicros,
    inviteeRewardMicros:
      setting.inviteeRewardMicros ?? defaults.inviteeRewardMicros,
    holdDays: setting.holdDays ?? defaults.holdDays,
    monthlyCap: setting.monthlyCap ?? defaults.monthlyCap,
  };
}

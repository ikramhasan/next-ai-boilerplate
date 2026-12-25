"use server";

import { z } from "zod";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/config";
import { messageKey } from "@/i18n/keys";
import {
  MAX_CREDIT_ADJUSTMENT_CREDITS,
  MAX_CREDIT_MARKUP_BPS,
  MAX_SIGNUP_CREDITS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import {
  ANNOUNCEMENT_TONES,
  type AnnouncementMessages,
  cleanAnnouncementText,
  MAX_ANNOUNCEMENT_CHARS,
  normalizeAnnouncementLink,
} from "@/lib/announcements/types";
import { type ActionResult, runAdminAction } from "@/lib/auth/action";
import { normalizeEmailDomain } from "@/lib/auth/email-domain-name";
import {
  MAX_GIFT_CODES,
  MAX_GIFT_CREDITS,
  MAX_GIFT_NAME_CHARS,
  MAX_GIFT_PEOPLE,
} from "@/lib/gifts/limits";
import {
  MAX_REFERRAL_CREDITS,
  MAX_REFERRAL_HOLD_DAYS,
  MAX_REFERRAL_MONTHLY_CAP,
  type ReferralTerms,
} from "@/lib/referrals/limits";
import { MAX_OPEN_REPORTS_PER_CHAT } from "@/lib/sharing/limits";
import { waitlistEmailSchema } from "@/lib/waitlist/email";
import * as announcements from "./announcements";
import * as emailDomains from "./email-domains";
import * as gifts from "./gifts";
import * as mutations from "./mutations";
import * as referrals from "./referrals";
import * as shareReports from "./share-reports";

/*
 * The admin's server actions. Every one is a public POST endpoint, so each
 * goes through `runAdminAction`: the admin check (anyone else gets a 404
 * result), zod, a per-admin rate limit, and a fresh session (`sudo`): a
 * `{ ok: false, code: "reauthenticate" }` result means "ask for the
 * password with `confirmPassword` (src/lib/auth/actions.ts) and send the
 * same action again".
 */

const unknownUser = messageKey("admin.errors.unknownUser");
const reasonRequired = messageKey("admin.errors.reasonRequired");
const reasonTooLong = messageKey("admin.errors.reasonTooLong");

const userIdSchema = z.object({ userId: z.uuid(unknownUser) });

const banSchema = z.object({
  userId: z.uuid(unknownUser),
  reason: z.string().trim().min(1, reasonRequired).max(500, reasonTooLong),
  /** ISO date-time; omitted or null: until lifted. */
  expiresAt: z.iso
    .datetime({
      offset: true,
      message: messageKey("admin.errors.invalidEndDate"),
    })
    .nullish(),
});

/** Suspend an account (sudo). */
export async function banUser(
  input: unknown,
): Promise<ActionResult<{ sessionsRevoked: number; turnsStopped: number }>> {
  return runAdminAction(
    banSchema,
    input,
    (data, admin) =>
      mutations.banUser(admin, {
        userId: data.userId,
        reason: data.reason,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      }),
    { sudo: true },
  );
}

/** Lift a ban (sudo). */
export async function unbanUser(
  input: unknown,
): Promise<ActionResult<{ wasBanned: boolean }>> {
  return runAdminAction(
    userIdSchema,
    input,
    (data, admin) => mutations.unbanUser(admin, data),
    { sudo: true },
  );
}

/** Sign a user out of every device (sudo). */
export async function revokeUserSessions(
  input: unknown,
): Promise<ActionResult<{ sessionsRevoked: number }>> {
  return runAdminAction(
    userIdSchema,
    input,
    (data, admin) => mutations.revokeUserSessions(admin, data),
    { sudo: true },
  );
}

const switchSchema = z.object({ enabled: z.boolean() });

/** Open or close sign-ups (sudo). */
export async function setSignupsEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "signupsEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}

/** Pause or resume new chat turns for everyone, admins included (sudo). */
export async function setChatEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "chatEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}

/** Open "anyone with the link" shares to anyone, or to nobody (sudo). */
export async function setPublicLinksEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "publicLinksEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}

const reportedChatSchema = z.object({
  chatId: z.uuid(messageKey("admin.errors.reportsSettled")),
});

/** Take a reported chat's link down (sudo). */
export async function takeDownShare(
  input: unknown,
): Promise<ActionResult<{ removed: true }>> {
  return runAdminAction(
    reportedChatSchema,
    input,
    (data, admin) => shareReports.takeDownShare(admin, data),
    { sudo: true },
  );
}

/** Put a link back that was taken down (sudo). */
export async function restoreShare(
  input: unknown,
): Promise<ActionResult<{ restored: true }>> {
  return runAdminAction(
    reportedChatSchema,
    input,
    (data, admin) => shareReports.restoreShare(admin, data),
    { sudo: true },
  );
}

const dismissReportsSchema = reportedChatSchema.extend({
  /** The reports the admin was shown. */
  reportIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_OPEN_REPORTS_PER_CHAT * 2),
});

/** Close the reports shown and leave the link alone (sudo). */
export async function dismissShareReports(
  input: unknown,
): Promise<ActionResult<{ dismissed: number }>> {
  return runAdminAction(
    dismissReportsSchema,
    input,
    (data, admin) => shareReports.dismissShareReports(admin, data),
    { sudo: true },
  );
}

/** Turn referrals on or off for everyone (sudo). */
export async function setReferralsEnabled(
  input: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  return runAdminAction(
    switchSchema,
    input,
    (data, admin) =>
      mutations.setAppSwitch(admin, {
        name: "referralsEnabled",
        enabled: data.enabled,
      }),
    { sudo: true },
  );
}

/** A whole number from 0 to `max`, or null for the default. */
function termSchema(max: number) {
  const message = messageKey("admin.errors.referralTerms");
  return z.number(message).int(message).min(0, message).max(max, message);
}

const referralTermsSchema = z.object({
  referrerCredits: termSchema(MAX_REFERRAL_CREDITS).nullable(),
  inviteeCredits: termSchema(MAX_REFERRAL_CREDITS).nullable(),
  holdDays: termSchema(MAX_REFERRAL_HOLD_DAYS).nullable(),
  monthlyCap: termSchema(MAX_REFERRAL_MONTHLY_CAP).nullable(),
});

/** What a referral is worth, for people who join from now on (sudo). */
export async function setReferralTerms(
  input: unknown,
): Promise<ActionResult<ReferralTerms>> {
  const micros = (credits: number | null) =>
    credits === null ? null : credits * MICRO_CREDITS_PER_CREDIT;
  return runAdminAction(
    referralTermsSchema,
    input,
    (data, admin) =>
      referrals.setReferralTerms(admin, {
        referrerRewardMicros: micros(data.referrerCredits),
        inviteeRewardMicros: micros(data.inviteeCredits),
        holdDays: data.holdDays,
        monthlyCap: data.monthlyCap,
      }),
    { sudo: true },
  );
}

const referralIdSchema = z.object({
  id: z.uuid(messageKey("admin.errors.referralSettled")),
});

/** Pay a waiting referral reward now (sudo). */
export async function approveReferral(
  input: unknown,
): Promise<ActionResult<{ outcome: referrals.ApprovalOutcome }>> {
  return runAdminAction(
    referralIdSchema,
    input,
    (data, admin) => referrals.approveReferral(admin, data),
    { sudo: true },
  );
}

/** Refuse a waiting referral reward (sudo). */
export async function rejectReferral(
  input: unknown,
): Promise<ActionResult<{ rejected: true }>> {
  return runAdminAction(
    referralIdSchema,
    input,
    (data, admin) => referrals.rejectReferral(admin, data),
    { sudo: true },
  );
}

/** Percent with at most two decimals: basis points are whole numbers. */
const percent = z
  .number(messageKey("admin.errors.markupNotNumber"))
  .finite()
  .min(0, messageKey("admin.errors.markupNegative"))
  .max(MAX_CREDIT_MARKUP_BPS / 100, messageKey("admin.errors.markupTooHigh"))
  .refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
    messageKey("admin.errors.markupDecimals"),
  );

const markupSchema = z.object({
  /** Percent on top of provider cost (75 = 75%); null restores the default. */
  markupPercent: percent.nullable(),
});

/** Set or reset the credit markup on provider cost (sudo). */
export async function setCreditMarkup(
  input: unknown,
): Promise<ActionResult<{ bps: number | null; inForceBps: number }>> {
  return runAdminAction(
    markupSchema,
    input,
    (data, admin) =>
      mutations.setCreditMarkup(admin, {
        bps:
          data.markupPercent === null
            ? null
            : Math.round(data.markupPercent * 100),
      }),
    { sudo: true },
  );
}

const signupCreditsSchema = z.object({
  /** Whole credits for each new account; null restores the default. */
  credits: z
    .number(messageKey("admin.errors.creditsNotNumber"))
    .int(messageKey("admin.errors.creditsWhole"))
    .min(0, messageKey("admin.errors.signupNegative"))
    .max(MAX_SIGNUP_CREDITS, messageKey("admin.errors.signupTooHigh"))
    .nullable(),
});

/** Set or reset the credits every new account gets (sudo). */
export async function setSignupCredits(
  input: unknown,
): Promise<ActionResult<{ micros: number | null; inForceMicros: number }>> {
  return runAdminAction(
    signupCreditsSchema,
    input,
    (data, admin) =>
      mutations.setSignupCredits(admin, {
        micros:
          data.credits === null
            ? null
            : data.credits * MICRO_CREDITS_PER_CREDIT,
      }),
    { sudo: true },
  );
}

const adjustCreditsSchema = z.object({
  userId: z.uuid(unknownUser),
  /** Whole credits: positive adds, negative removes. */
  credits: z
    .number(messageKey("admin.errors.creditsNotNumber"))
    .int(messageKey("admin.errors.creditsWhole"))
    .refine((value) => value !== 0, messageKey("admin.errors.creditsZero"))
    .refine(
      (value) => Math.abs(value) <= MAX_CREDIT_ADJUSTMENT_CREDITS,
      messageKey("admin.errors.adjustmentTooHigh"),
    ),
  reason: z.string().trim().min(1, reasonRequired).max(500, reasonTooLong),
});

/** Add or remove one user's credits (sudo). */
export async function adjustUserCredits(input: unknown): Promise<
  ActionResult<{
    grantId: string;
    amountMicros: number;
    remainingMicros: number;
  }>
> {
  return runAdminAction(
    adjustCreditsSchema,
    input,
    (data, admin) =>
      mutations.adjustUserCredits(admin, {
        userId: data.userId,
        amountMicros: data.credits * MICRO_CREDITS_PER_CREDIT,
        reason: data.reason,
      }),
    { sudo: true },
  );
}

const waitlistMissing = messageKey("admin.errors.waitlistMissing");

const waitlistIdsSchema = z.object({
  ids: z.array(z.uuid(waitlistMissing)).min(1, waitlistMissing),
});

/** Invite waitlist entries: each gets an email with a sign-up link (sudo). */
export async function inviteWaitlistEntries(
  input: unknown,
): Promise<ActionResult<mutations.WaitlistInviteResult>> {
  return runAdminAction(
    waitlistIdsSchema,
    input,
    (data, admin) => mutations.inviteToWaitlist(admin, { ids: data.ids }),
    { sudo: true },
  );
}

const waitlistEmailInputSchema = z.object({ email: waitlistEmailSchema });

/** Invite an address that is not on the list yet (sudo). */
export async function inviteWaitlistEmail(
  input: unknown,
): Promise<ActionResult<mutations.WaitlistInviteResult>> {
  return runAdminAction(
    waitlistEmailInputSchema,
    input,
    (data, admin) => mutations.inviteToWaitlist(admin, { email: data.email }),
    { sudo: true },
  );
}

/** Take an entry off the waitlist (sudo). */
export async function removeWaitlistEntry(
  input: unknown,
): Promise<ActionResult<{ removed: true }>> {
  return runAdminAction(
    z.object({ id: z.uuid(waitlistMissing) }),
    input,
    (data, admin) => mutations.removeFromWaitlist(admin, data),
    { sudo: true },
  );
}

const emailDomainSchema = z.string().transform((value, ctx) => {
  const domain = normalizeEmailDomain(value);
  if (domain === null) {
    ctx.addIssue({
      code: "custom",
      message: messageKey("admin.errors.domainInvalid"),
    });
    return z.NEVER;
  }
  return domain;
});

/** Allow or block sign-ups from an email domain (sudo). */
export async function setEmailDomainRule(
  input: unknown,
): Promise<ActionResult<emailDomains.EmailDomainRuleRow>> {
  return runAdminAction(
    z.object({ domain: emailDomainSchema, rule: z.enum(["allow", "block"]) }),
    input,
    (data, admin) => emailDomains.setEmailDomainRule(admin, data),
    { sudo: true },
  );
}

/** Leave an email domain to the bundled disposable list again (sudo). */
export async function removeEmailDomainRule(
  input: unknown,
): Promise<ActionResult<{ removed: true }>> {
  return runAdminAction(
    z.object({ domain: emailDomainSchema }),
    input,
    (data, admin) => emailDomains.removeEmailDomainRule(admin, data),
    { sudo: true },
  );
}

/** One line of an announcement, cleaned to one line, then checked. */
function announcementLine(required: boolean) {
  const line = z
    .string()
    .max(
      MAX_ANNOUNCEMENT_CHARS,
      messageKey("admin.errors.announcementTooLong"),
    );
  return z
    .string()
    .transform(cleanAnnouncementText)
    .pipe(
      required
        ? line.min(1, messageKey("admin.errors.announcementRequired"))
        : line,
    );
}

/** One field per language; only the default language's is required. */
const announcementShape: Record<string, z.ZodType<string | undefined>> = {};
for (const locale of LOCALES) {
  announcementShape[locale] =
    locale === DEFAULT_LOCALE
      ? announcementLine(true)
      : announcementLine(false).optional();
}

const announcementMessages = z
  .object(announcementShape)
  .transform((messages) => {
    const kept: Partial<Record<Locale, string>> = {};
    for (const locale of LOCALES) {
      const text = messages[locale];
      if (text) {
        kept[locale] = text;
      }
    }
    return kept as AnnouncementMessages;
  });

const publishAnnouncementSchema = z.object({
  messages: announcementMessages,
  /** `https:` or a path on this site; empty or omitted: no link. */
  linkUrl: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) {
        return null;
      }
      const link = normalizeAnnouncementLink(value);
      if (link === null) {
        ctx.addIssue({
          code: "custom",
          message: messageKey("admin.errors.announcementLink"),
        });
        return z.NEVER;
      }
      return link;
    }),
  tone: z.enum(ANNOUNCEMENT_TONES),
});

/** Show an announcement to every signed-in user, replacing the live one (sudo). */
export async function publishAnnouncement(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return runAdminAction(
    publishAnnouncementSchema,
    input,
    (data, admin) => announcements.publishAnnouncement(admin, data),
    { sudo: true },
  );
}

/** Take the live announcement down (sudo). */
export async function endAnnouncement(
  input: unknown,
): Promise<ActionResult<{ ended: boolean }>> {
  return runAdminAction(
    z.object({}),
    input,
    (_data, admin) => announcements.endAnnouncement(admin),
    { sudo: true },
  );
}

/** A whole number of people from 1 to `max`. */
function giftPeople(max: number) {
  const message = messageKey("admin.errors.giftPeople");
  return z.number(message).int(message).min(1, message).max(max, message);
}

const giftCredits = messageKey("admin.errors.giftCredits");
const giftBase = {
  name: z
    .string()
    .trim()
    .min(1, messageKey("admin.errors.giftName"))
    .max(MAX_GIFT_NAME_CHARS, messageKey("admin.errors.giftName")),
  credits: z
    .number(giftCredits)
    .int(giftCredits)
    .min(1, giftCredits)
    .max(MAX_GIFT_CREDITS, giftCredits),
  /** The last day (UTC, `YYYY-MM-DD`) it can be redeemed; null: no end. */
  lastDay: z.iso.date(messageKey("admin.errors.giftExpiry")).nullable(),
};

const createGiftSchema = z.discriminatedUnion("kind", [
  z.object({
    ...giftBase,
    kind: z.literal("shared"),
    people: giftPeople(MAX_GIFT_PEOPLE),
  }),
  z.object({
    ...giftBase,
    kind: z.literal("single"),
    people: giftPeople(MAX_GIFT_CODES),
  }),
]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Make a gift; the answer is the only time its codes are shown (sudo). */
export async function createGift(
  input: unknown,
): Promise<ActionResult<{ id: string; codes: string[] }>> {
  return runAdminAction(
    createGiftSchema,
    input,
    ({ lastDay, ...data }, admin) =>
      gifts.createGift(admin, {
        ...data,
        expiresAt: lastDay
          ? new Date(new Date(`${lastDay}T00:00:00Z`).getTime() + DAY_MS)
          : null,
      }),
    { sudo: true },
  );
}

/** Stop a gift's codes (sudo). */
export async function endGift(
  input: unknown,
): Promise<ActionResult<{ ended: boolean }>> {
  return runAdminAction(
    z.object({ id: z.uuid(messageKey("admin.errors.giftMissing")) }),
    input,
    (data, admin) => gifts.endGift(admin, data),
    { sudo: true },
  );
}

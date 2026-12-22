import "server-only";
import { db } from "@/db/client";
import { referralInvite } from "@/db/schema/referral";
import type { Locale } from "@/i18n/config";
import { readAppSettings } from "@/lib/admin/enforcement";
import { accountOfMailbox } from "@/lib/auth/account-rules";
import { ActionError } from "@/lib/auth/action";
import { referralUrl } from "@/lib/auth/links";
import { mailboxOf } from "@/lib/auth/mailbox";
import { consumeRateLimit, emailKey } from "@/lib/auth/rate-limit";
import { queueEmail } from "@/lib/email/send";
import { referralInviteTemplate } from "@/lib/email/templates";
import {
  REFERRAL_INVITES_PER_DAY,
  REFERRAL_INVITES_PER_MAILBOX,
} from "./limits";
import { getReferralCode, referralsEnabled } from "./store";

/**
 * Invite one address by email. The inviter always sees "Invited": never
 * that the address has an account (which gets no email), that others
 * invited it too (at most two emails a week reach a mailbox), or that it
 * was invited before (once per inviter).
 */
export async function inviteByEmail(
  inviter: { id: string; name: string; email: string },
  email: string,
  locale: Locale,
): Promise<void> {
  if (!(await referralsEnabled())) {
    throw new ActionError(404, "errors.notFound");
  }
  const mailbox = mailboxOf(email);
  if (mailbox === mailboxOf(inviter.email)) {
    throw new ActionError(400, "referrals.errors.ownEmail");
  }
  const { allowed } = await consumeRateLimit(
    `referral-invites:${inviter.id}`,
    REFERRAL_INVITES_PER_DAY,
  );
  if (!allowed) {
    throw new ActionError(429, "referrals.errors.tooMany");
  }
  const added = await db
    .insert(referralInvite)
    .values({ userId: inviter.id, email, mailbox })
    .onConflictDoNothing()
    .returning({ id: referralInvite.id });
  if (added.length === 0 || (await accountOfMailbox(email))) {
    return;
  }
  const toMailbox = await consumeRateLimit(
    `referral-invited:${emailKey(mailbox)}`,
    REFERRAL_INVITES_PER_MAILBOX,
  );
  if (!toMailbox.allowed) {
    return;
  }
  const [code, { referralTerms }] = await Promise.all([
    getReferralCode(inviter.id),
    readAppSettings(),
  ]);
  queueEmail(
    email,
    referralInviteTemplate({
      locale,
      inviterName: inviter.name,
      creditMicros: referralTerms.inviteeRewardMicros,
      url: referralUrl(code),
    }),
  );
}

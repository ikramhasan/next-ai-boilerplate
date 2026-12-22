"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { getRequestLocale } from "@/i18n/server";
import { trackFeature } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { waitlistEmailSchema } from "@/lib/waitlist/email";
import { inviteByEmail } from "./invites";
import { claimReferral } from "./store";

/* Server actions of the referrals page. The user is always the session's. */

/** Invite someone by email. */
export async function inviteByEmailAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    z.object({ email: waitlistEmailSchema }),
    input,
    async ({ email }, user) => {
      await inviteByEmail(user, email, await getRequestLocale());
      trackFeature(user.id, "referral_invite");
      return null;
    },
    { rateLimit: { name: "referral-invite", window: 60, max: 20 } },
  );
}

/** Enter an invite code after signing up. */
export async function claimReferralAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    z.object({ code: z.string().max(64) }),
    input,
    async ({ code }, user) => {
      if (!(await claimReferral(user, code, await headers()))) {
        throw new ActionError(400, messageKey("auth.errors.invalidInviteCode"));
      }
      return null;
    },
    { rateLimit: { name: "referral-claim", window: 60 * 60, max: 10 } },
  );
}

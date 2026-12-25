"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { trackFeature } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { GIFT_ATTEMPTS_PER_USER } from "./limits";
import { type GiftRefusal, mayTryGiftCode, redeemGift } from "./store";

const REFUSALS = {
  unusable: messageKey("gifts.errors.unusable"),
  already: messageKey("gifts.errors.already"),
  own: messageKey("gifts.errors.own"),
} as const satisfies Record<GiftRefusal, string>;

/** Redeem a gift code for the signed-in user. */
export async function redeemGiftAction(
  input: unknown,
): Promise<ActionResult<{ creditMicros: number }>> {
  return runAction(
    z.object({ code: z.string().max(64, REFUSALS.unusable) }),
    input,
    async ({ code }, user) => {
      if (!(await mayTryGiftCode(await headers()))) {
        throw new ActionError(429, "errors.tooManyAttempts");
      }
      const result = await redeemGift(user.id, code);
      if (!result.ok) {
        throw new ActionError(400, REFUSALS[result.reason]);
      }
      trackFeature(user.id, "gift_code");
      return { creditMicros: result.creditMicros };
    },
    { rateLimit: { name: "gift-redeem", ...GIFT_ATTEMPTS_PER_USER } },
  );
}

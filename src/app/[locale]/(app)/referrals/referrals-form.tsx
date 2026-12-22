"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  ReferralsView,
  type ReferralsViewProps,
} from "@/components/referrals/referrals-view";
import { toast } from "@/components/ui/toast";
import { useAppRouter } from "@/i18n/use-app-router";
import type { ActionResult } from "@/lib/auth/action";
import { formatCredits } from "@/lib/credits/format";
import {
  claimReferralAction,
  inviteByEmailAction,
} from "@/lib/referrals/actions";

/** Wires the page to the server actions; each change refreshes it. */
export function ReferralsForm(
  props: Omit<ReferralsViewProps, "onInvite" | "onClaim">,
) {
  const router = useAppRouter();
  const t = useTranslations("referrals.claim");
  const locale = useLocale();
  const changed = (result: ActionResult) => {
    if (!result.ok) {
      return { ok: false as const, error: result.error };
    }
    router.refresh();
    return { ok: true as const };
  };
  return (
    <ReferralsView
      {...props}
      onInvite={async (email) => changed(await inviteByEmailAction({ email }))}
      onClaim={async (code) => {
        const result = await claimReferralAction({ code });
        if (result.ok && props.invite?.inviteeRewardMicros) {
          toast.add({
            title: t("done", {
              amount: formatCredits(props.invite.inviteeRewardMicros, locale),
            }),
            type: "success",
          });
        }
        return changed(result);
      }}
    />
  );
}

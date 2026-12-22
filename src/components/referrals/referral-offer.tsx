"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatCredits } from "@/lib/credits/format";

/** What an invited person's first subscription gives each side. */
export function ReferralOffer({
  referrerRewardMicros,
  inviteeRewardMicros,
}: {
  referrerRewardMicros: number;
  inviteeRewardMicros: number;
}) {
  const t = useTranslations("referrals");
  const locale = useLocale();
  const mine = formatCredits(referrerRewardMicros, locale);
  return referrerRewardMicros === inviteeRewardMicros
    ? t("offerBoth", { amount: mine })
    : t("offerEach", {
        mine,
        theirs: formatCredits(inviteeRewardMicros, locale),
      });
}

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import {
  ReferralsFrame,
  ReferralsSkeleton,
} from "@/components/referrals/referrals-view";
import { intlLocale } from "@/i18n/config";
import { readAppSettings } from "@/lib/admin/enforcement";
import { referralUrl } from "@/lib/auth/links";
import { requireUser } from "@/lib/auth/session";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import {
  canClaimReferral,
  getReferralCode,
  listReferrals,
  referralsEnabled,
} from "@/lib/referrals/store";
import { ReferralsForm } from "./referrals-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("referrals") };
}

/**
 * "Invite friends" (`src/lib/referrals/`): the user's link and code, and
 * everyone they invited. Per request, behind <Suspense>; the frame
 * prerenders. While an admin has referrals off, only people already
 * invited are left to see, and without any it is a 404.
 */
export default function ReferralsPage() {
  return (
    <ReferralsFrame>
      <Suspense fallback={<ReferralsSkeleton />}>
        <Referrals />
      </Suspense>
    </ReferralsFrame>
  );
}

async function Referrals() {
  const user = await requireUser("/referrals");
  const [enabled, people, canClaim, settings, locale, jar] = await Promise.all([
    referralsEnabled(),
    listReferrals(user.id),
    canClaimReferral(user.id),
    readAppSettings(),
    getLocale(),
    cookies(),
  ]);
  if (!enabled && people.length === 0) {
    notFound();
  }
  const code = enabled ? await getReferralCode(user.id) : null;
  // Written here, so the server and the browser agree which day it is.
  const zone = decodeURIComponent(jar.get(TIME_ZONE_COOKIE)?.value ?? "");
  const dates = new Intl.DateTimeFormat(intlLocale(locale), {
    day: "numeric",
    month: "short",
    timeZone: isTimeZone(zone) ? zone : "UTC",
  });
  return (
    <ReferralsForm
      invite={
        code
          ? {
              code,
              url: referralUrl(code),
              referrerRewardMicros: settings.referralTerms.referrerRewardMicros,
              inviteeRewardMicros: settings.referralTerms.inviteeRewardMicros,
            }
          : null
      }
      people={people.map((person) => ({
        ...person,
        dueLabel: person.dueAt ? dates.format(new Date(person.dueAt)) : null,
      }))}
      canClaim={canClaim}
    />
  );
}

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { intlLocale, isLocale } from "@/i18n/config";
import { readAppSettings } from "@/lib/admin/enforcement";
import { requireUser } from "@/lib/auth/session";
import { getAutoTopUpView } from "@/lib/billing/auto-top-up-store";
import { billingEnabled } from "@/lib/billing/config";
import { getSubscriptionView } from "@/lib/billing/manage";
import { canBuyPacks } from "@/lib/billing/packs-store";
import { isTimeZone } from "@/lib/chat-ui/group-chats";
import { TIME_ZONE_COOKIE } from "@/lib/chat-ui/preferences";
import { pendingInviteeReward } from "@/lib/referrals/store";
import { BillingForm } from "./billing-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.billing");
  return { title: t("pageTitle") };
}

/**
 * The user's plan: the plans to choose from, or the one they are on and
 * what can be done with it, and credit packs while it is paid. Read per
 * request for the session's user,
 * never cached. A 404 where billing is off (the proxy answers first).
 */
export default function BillingPage(
  props: PageProps<"/[locale]/settings/billing">,
) {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={1} />}>
      <Billing {...props} />
    </Suspense>
  );
}

async function Billing({
  searchParams,
}: PageProps<"/[locale]/settings/billing">) {
  const params = await searchParams;
  const user = await requireUser("/settings/billing");
  if (!billingEnabled()) {
    notFound();
  }
  const [subscription, packs, autoTopUp, settings, reward, locale, jar] =
    await Promise.all([
      getSubscriptionView(user.id),
      canBuyPacks(user.id),
      getAutoTopUpView(user.id),
      readAppSettings(),
      pendingInviteeReward(user.id),
      getLocale(),
      cookies(),
    ]);
  // The date in the viewer's own time zone and language, written here so
  // the server and the browser cannot disagree about which day it is.
  const zone = decodeURIComponent(jar.get(TIME_ZONE_COOKIE)?.value ?? "");
  const dates = new Intl.DateTimeFormat(
    intlLocale(isLocale(locale) ? locale : "en"),
    { dateStyle: "long", timeZone: isTimeZone(zone) ? zone : "UTC" },
  );
  // Set by the provider on the way back from its checkout. Only an id to
  // look up: what it bought, and for whom, is asked of the provider.
  const checkoutId =
    typeof params.checkout_id === "string" && params.checkout_id.length <= 200
      ? params.checkout_id
      : null;
  return (
    <BillingForm
      subscription={
        subscription
          ? {
              ...subscription,
              periodEndLabel: subscription.periodEnd
                ? dates.format(new Date(subscription.periodEnd))
                : "",
            }
          : null
      }
      checkoutId={checkoutId}
      // What the checkout was for: a pack's success URL says so. Only a
      // hint for which question to ask; the answer comes from the provider.
      purchase={params.purchase === "credits" ? "credits" : "plan"}
      packs={packs}
      // Whoever has it on can turn it off, whatever became of their plan.
      autoTopUp={packs || autoTopUp?.on ? autoTopUp : null}
      rewardMicros={reward}
      referralTerms={settings.referralsEnabled ? settings.referralTerms : null}
    />
  );
}

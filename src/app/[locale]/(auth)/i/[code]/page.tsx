import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ReferralView } from "@/components/auth/referral-view";
import { siteConfig } from "@/config/site";
import { redirectTo } from "@/i18n/navigation";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { getCurrentUser } from "@/lib/auth/session";
import { DEFAULT_REFERRAL_CREDITS } from "@/lib/referrals/limits";
import { lookUpReferrer } from "@/lib/referrals/store";

/*
 * An invite link (AGENTS.md "Referrals"). The proxy already remembered the
 * code in a cookie; this says who sent it and what it is worth. A code
 * that leads nowhere still leads to signing up. The title names nobody:
 * link previews and search engines read it.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  const title = t("invited", { appName: siteConfig.name });
  return {
    title: { absolute: title },
    openGraph: { title },
    robots: { index: false, follow: false },
  };
}

export default function InvitePage({
  params,
}: PageProps<"/[locale]/i/[code]">) {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={0} />}>
      <Invite params={params} />
    </Suspense>
  );
}

async function Invite({
  params,
}: {
  params: PageProps<"/[locale]/i/[code]">["params"];
}) {
  const { code } = await params;
  const [user, referrer] = await Promise.all([
    getCurrentUser(),
    lookUpReferrer(code, await headers()),
  ]);
  if (!referrer) {
    redirectTo(user ? "/" : "/sign-up");
  }
  return (
    <ReferralView
      name={referrer.firstName}
      creditMicros={DEFAULT_REFERRAL_CREDITS * MICRO_CREDITS_PER_CREDIT}
      signedIn={user !== null}
    />
  );
}

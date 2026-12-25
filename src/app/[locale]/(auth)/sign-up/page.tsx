import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ForgetDevice } from "@/components/auth/forget-device";
import { readAppSettings } from "@/lib/admin/enforcement";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";
import { REFERRAL_COOKIE } from "@/lib/referrals/code";
import { lookUpReferrer, referralsEnabled } from "@/lib/referrals/store";
import { readInvitation } from "@/lib/waitlist/store";
import { SignUpForm } from "./sign-up-form";
import { WaitlistForm } from "./waitlist-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: t("signUp"),
    robots: { index: true },
    alternates: { canonical: "/sign-up" },
  };
}

export default function SignUpPage({
  searchParams,
}: PageProps<"/[locale]/sign-up">) {
  return (
    <>
      <ForgetDevice />
      <Suspense fallback={<AuthCardSkeleton rows={4} />}>
        <SignUpGate searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/**
 * The form, or the waitlist while sign-ups are closed (read per request).
 * An invitation link (`?invite=`) fills in the invited address and shows
 * the form either way. The server decides for itself (`mayCreateAccount`
 * in `/api/sign-up` and Better Auth): the link only saves typing.
 */
async function SignUpGate({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/sign-up">["searchParams"];
}) {
  await connection();
  const { next, invite } = await searchParams;
  const [{ signupsEnabled }, invitation] = await Promise.all([
    readAppSettings(),
    readInvitation(invite),
  ]);
  if (signupsEnabled || invitation) {
    const code = (await cookies()).get(REFERRAL_COOKIE)?.value;
    const [referrer, referrals] = await Promise.all([
      lookUpReferrer(code, await headers()),
      referralsEnabled(),
    ]);
    return (
      <SignUpForm
        invitedEmail={invitation?.email}
        referrerName={referrer?.firstName}
        askForCode={referrals && !referrer}
      />
    );
  }
  return (
    <WaitlistForm
      signInHref={withReturnPath("/sign-in", returnPathFrom(next))}
    />
  );
}

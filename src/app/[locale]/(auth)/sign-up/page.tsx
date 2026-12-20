import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ForgetDevice } from "@/components/auth/forget-device";
import { readAppSettings } from "@/lib/admin/enforcement";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";
import { readInvitation } from "@/lib/waitlist/store";
import { SignUpForm } from "./sign-up-form";
import { WaitlistForm } from "./waitlist-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("signUp") };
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
    return <SignUpForm invitedEmail={invitation?.email} />;
  }
  return (
    <WaitlistForm
      signInHref={withReturnPath("/sign-in", returnPathFrom(next))}
    />
  );
}

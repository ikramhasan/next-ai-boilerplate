import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { SignupsClosedView } from "@/components/auth/signups-closed-view";
import { readAppSettings } from "@/lib/admin/enforcement";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";
import { SignUpForm } from "./sign-up-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("signUp") };
}

export default function SignUpPage({
  searchParams,
}: PageProps<"/[locale]/sign-up">) {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={4} />}>
      <SignUpGate searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The form, or the closed state when an admin closed sign-ups (read per
 * request). The server refuses the sign-up either way (`/api/sign-up`,
 * Better Auth).
 */
async function SignUpGate({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/sign-up">["searchParams"];
}) {
  await connection();
  const { signupsEnabled } = await readAppSettings();
  if (signupsEnabled) {
    return <SignUpForm />;
  }
  const { next } = await searchParams;
  return (
    <SignupsClosedView
      signInHref={withReturnPath("/sign-in", returnPathFrom(next))}
    />
  );
}

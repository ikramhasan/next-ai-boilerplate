import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { TwoFactorForm } from "./two-factor-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("twoFactor") };
}

/*
 * The second step of a password sign-in. Reachable without a session on
 * purpose: Better Auth holds the pending sign-in in a short-lived signed
 * cookie, and no session exists until a code is verified, so skipping this
 * page leaves the visitor signed out.
 */
export default function TwoFactorPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={1} />}>
      <TwoFactorForm />
    </Suspense>
  );
}

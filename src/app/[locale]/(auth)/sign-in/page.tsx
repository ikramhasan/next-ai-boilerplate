import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ForgetDevice } from "@/components/auth/forget-device";
import { env } from "@/env";
import { SignInForm } from "./sign-in-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: t("signIn"),
    robots: { index: true },
    alternates: { canonical: "/sign-in" },
  };
}

export default function SignInPage() {
  return (
    <>
      <ForgetDevice />
      <Suspense fallback={<AuthCardSkeleton rows={2} />}>
        <SignInForm
          googleEnabled={Boolean(
            env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
          )}
        />
      </Suspense>
    </>
  );
}

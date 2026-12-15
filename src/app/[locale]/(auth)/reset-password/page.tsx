import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ResetPasswordForm } from "./reset-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: t("resetPassword"),
    // The URL carries a reset token: never send it to another origin.
    referrer: "no-referrer",
  };
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={2} />}>
      <ResetPasswordForm />
    </Suspense>
  );
}

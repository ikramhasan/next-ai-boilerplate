import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { CheckEmailForm } from "./check-email-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("checkEmail") };
}

export default function CheckEmailPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={1} />}>
      <CheckEmailForm />
    </Suspense>
  );
}

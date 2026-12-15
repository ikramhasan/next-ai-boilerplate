import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import {
  type VerifyEmailStatus,
  VerifyEmailView,
} from "@/components/auth/verify-email-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("verifyEmail") };
}

/*
 * Where Better Auth's /api/auth/verify-email redirects after checking the
 * link (`callbackURL=/verify-email?status=ok`, see `links.ts`). Failures
 * carry Better Auth's code in `error`.
 */
function statusFrom(error: unknown, ok: unknown): VerifyEmailStatus {
  if (error === "TOKEN_EXPIRED") {
    return "expired";
  }
  return error === undefined && ok === "ok" ? "verified" : "invalid";
}

async function VerifyResult({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/verify-email">["searchParams"];
}) {
  const { error, status: ok } = await searchParams;
  return <VerifyEmailView status={statusFrom(error, ok)} />;
}

export default function VerifyEmailPage({
  searchParams,
}: PageProps<"/[locale]/verify-email">) {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={0} />}>
      <VerifyResult searchParams={searchParams} />
    </Suspense>
  );
}

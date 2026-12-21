import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { ForgetDevice } from "@/components/auth/forget-device";
import {
  type VerifyEmailStatus,
  VerifyEmailView,
} from "@/components/auth/verify-email-view";
import { returnPathFrom } from "@/lib/auth/return-path";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("verifyEmail") };
}

/*
 * Where Better Auth's /api/auth/verify-email redirects after checking the
 * link (`callbackURL=/verify-email?status=ok[&next=…]`, see `links.ts`).
 * Failures carry Better Auth's code in `error`. `next` is the return path,
 * validated again here and handed on to sign-in or the resend page.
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
  const { error, status: ok, next } = await searchParams;
  return (
    <VerifyEmailView
      status={statusFrom(error, ok)}
      returnPath={returnPathFrom(next)}
    />
  );
}

export default function VerifyEmailPage({
  searchParams,
}: PageProps<"/[locale]/verify-email">) {
  return (
    <>
      <ForgetDevice />
      <Suspense fallback={<AuthCardSkeleton rows={0} />}>
        <VerifyResult searchParams={searchParams} />
      </Suspense>
    </>
  );
}

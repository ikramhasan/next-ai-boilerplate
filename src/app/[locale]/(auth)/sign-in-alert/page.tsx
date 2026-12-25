import type { Metadata } from "next";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { getCurrentSession } from "@/lib/auth/session";
import { readSignInAlert } from "@/lib/auth/sign-in-devices";
import { SignInAlertForm } from "./sign-in-alert-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: t("signInAlert"),
    // The URL carries a token: never send it to another origin.
    referrer: "no-referrer",
    robots: { index: false, follow: false },
  };
}

/*
 * Where the link in a new sign-in email lands (AGENTS.md "Sign-in alerts"),
 * signed in or not. Opening it only shows what it is about: mail scanners
 * open links. The button does the signing out.
 */
export default function SignInAlertPage({
  searchParams,
}: PageProps<"/[locale]/sign-in-alert">) {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={0} />}>
      <SignInAlert searchParams={searchParams} />
    </Suspense>
  );
}

async function SignInAlert({
  searchParams,
}: {
  searchParams: PageProps<"/[locale]/sign-in-alert">["searchParams"];
}) {
  // Whether the link has run out depends on the time of the request.
  await connection();
  const { token } = await searchParams;
  const current = await getCurrentSession();
  const alert = await readSignInAlert(token, current?.session.id ?? null);
  return (
    <SignInAlertForm
      alert={alert}
      token={typeof token === "string" ? token : ""}
    />
  );
}

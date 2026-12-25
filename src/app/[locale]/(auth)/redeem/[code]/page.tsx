import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { withReturnPath } from "@/lib/auth/return-path";
import { getCurrentUser } from "@/lib/auth/session";
import { giftPath, normalizeGiftCode } from "@/lib/gifts/code";
import { previewGift } from "@/lib/gifts/store";
import { GiftForm } from "./gift-form";

/*
 * A gift link (AGENTS.md "Gift codes"). Opening it redeems nothing. The
 * title says nothing of what the code is worth: link previews and search
 * engines read it.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    title: t("gift"),
    openGraph: { title: t("gift") },
    robots: { index: false, follow: false },
    // The address holds the code: no other site is told it.
    referrer: "no-referrer",
  };
}

export default function RedeemPage({
  params,
}: PageProps<"/[locale]/redeem/[code]">) {
  return (
    <Suspense fallback={<AuthCardSkeleton rows={0} />}>
      <Gift params={params} />
    </Suspense>
  );
}

async function Gift({
  params,
}: {
  params: PageProps<"/[locale]/redeem/[code]">["params"];
}) {
  const { code } = await params;
  const user = await getCurrentUser();
  const gift = await previewGift(code, user, await headers());
  const known = normalizeGiftCode(code);
  // Signing up and confirming the address come back here (`next`).
  const worthReturning = gift.ok || gift.reason === "busy";
  const returnPath = worthReturning && known ? giftPath(known) : null;
  return (
    <GiftForm
      code={known ?? ""}
      gift={gift}
      signedIn={user !== null}
      signUpHref={withReturnPath("/sign-up", returnPath)}
      signInHref={withReturnPath("/sign-in", returnPath)}
    />
  );
}

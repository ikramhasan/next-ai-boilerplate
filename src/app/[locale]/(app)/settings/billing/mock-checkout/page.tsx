import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsPageSkeleton } from "@/components/settings/settings-page-skeleton";
import { requireUser } from "@/lib/auth/session";
import { billingMocked } from "@/lib/billing/config";
import { mockCheckoutOf } from "@/lib/billing/mock-backend";
import { MockCheckoutView } from "./mock-checkout-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.billing.mock");
  return { title: t("pageTitle") };
}

/**
 * Test scaffolding: the mock provider's stand-in for the hosted checkout
 * page. A 404 unless CREEM_MOCK=true, so it does not exist in a real
 * deployment.
 */
export default function MockCheckoutPage(
  props: PageProps<"/[locale]/settings/billing/mock-checkout">,
) {
  return (
    <Suspense fallback={<SettingsPageSkeleton sections={1} />}>
      <MockCheckout {...props} />
    </Suspense>
  );
}

async function MockCheckout({
  searchParams,
}: PageProps<"/[locale]/settings/billing/mock-checkout">) {
  const params = await searchParams;
  const checkoutId = typeof params.checkout === "string" ? params.checkout : "";
  const user = await requireUser(
    `/settings/billing/mock-checkout?${new URLSearchParams({ checkout: checkoutId }).toString()}`,
  );
  if (!billingMocked()) {
    notFound();
  }
  const checkout = checkoutId ? mockCheckoutOf(checkoutId) : null;
  // Someone else's checkout, a paid one and an unknown one look the same.
  const mine = checkout?.userId === user.id && !checkout.paid;
  return (
    <MockCheckoutView
      checkoutId={checkoutId}
      choice={mine && checkout ? checkout.choice : null}
      pack={mine && checkout ? checkout.pack : null}
    />
  );
}

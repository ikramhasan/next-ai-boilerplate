"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { payMockCheckoutAction } from "@/lib/billing/actions";
import { formatPrice } from "@/lib/billing/format";
import { PLANS, type PlanChoice } from "@/lib/billing/plans";

/** The mock provider's checkout: plain, for tests and development. */
export function MockCheckoutView({
  checkoutId,
  choice,
}: {
  checkoutId: string;
  /** What the checkout is for; null when it is not this user's to pay. */
  choice: PlanChoice | null;
}) {
  const t = useTranslations("settings.billing");
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!choice) {
    return (
      <SettingsSection id="mock-checkout" title={t("mock.title")}>
        <p className="text-muted-foreground text-sm">{t("mock.missing")}</p>
      </SettingsSection>
    );
  }
  const plan = PLANS[choice.plan];
  const price = formatPrice(plan.priceCents[choice.interval], locale);

  async function pay() {
    setPending(true);
    setError(null);
    const result = await payMockCheckoutAction({ checkoutId });
    if (result.ok) {
      // Back to the app, as the provider's page would send them.
      window.location.assign(result.data.url);
      return;
    }
    setPending(false);
    setError(result.error);
  }

  return (
    <SettingsSection id="mock-checkout" title={t("mock.title")}>
      <p className="font-medium text-sm tabular-nums">
        {plan.name}
        <span className="ms-2 font-normal text-muted-foreground">
          {t(choice.interval === "month" ? "perMonth" : "perYear", { price })}
        </span>
      </p>
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : null}
      <Button disabled={pending} onClick={() => void pay()} className="w-fit">
        {pending ? <Spinner size="sm" /> : null}
        {t("mock.pay", { price })}
      </Button>
    </SettingsSection>
  );
}

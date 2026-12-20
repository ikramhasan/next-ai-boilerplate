"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  type BillingResult,
  type BillingSubscription,
  BillingView,
} from "@/components/billing/billing-view";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { SettingsSection } from "@/components/settings/settings-section";
import { Spinner } from "@/components/ui/spinner";
import { useAppRouter } from "@/i18n/use-app-router";
import type { ActionResult } from "@/lib/auth/action";
import {
  cancelPlanAction,
  changePlanAction,
  confirmCheckoutAction,
  keepCurrentPlanAction,
  openPortalAction,
  resumePlanAction,
  startCheckoutAction,
} from "@/lib/billing/actions";

/** How often, and for how long, a returning checkout is asked about. */
const CONFIRM_EVERY_MS = 2000;
const CONFIRM_TRIES = 10;

function outcome(result: ActionResult<unknown>): BillingResult {
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

/**
 * Wires the view to the server actions. Each change refreshes the page
 * and the sidebar's credit meter; a checkout and the portal send the
 * browser to the link the server made.
 */
export function BillingForm({
  subscription,
  checkoutId,
}: {
  subscription: BillingSubscription | null;
  /** Set when the browser has just come back from the checkout. */
  checkoutId: string | null;
}) {
  const router = useAppRouter();
  const { credits } = useChatApp();

  const changed = (result: ActionResult<unknown>): BillingResult => {
    if (result.ok) {
      router.refresh();
      void credits.refresh();
    }
    return outcome(result);
  };
  const leaveFor = (result: ActionResult<{ url: string }>): BillingResult => {
    if (result.ok) {
      window.location.assign(result.data.url);
    }
    return outcome(result);
  };

  if (checkoutId && !subscription) {
    return <CheckoutReturn checkoutId={checkoutId} />;
  }
  return (
    <>
      {checkoutId ? <CleanUrl /> : null}
      <BillingView
        subscription={subscription}
        onCheckout={async (choice) =>
          leaveFor(await startCheckoutAction(choice))
        }
        onChangePlan={async (choice) => changed(await changePlanAction(choice))}
        onKeepPlan={async () => changed(await keepCurrentPlanAction())}
        onCancel={async () => changed(await cancelPlanAction())}
        onResume={async () => changed(await resumePlanAction())}
        onPortal={async () => leaveFor(await openPortalAction())}
      />
    </>
  );
}

/** The plan is already here: only the checkout's parameters are left. */
function CleanUrl() {
  const router = useAppRouter();
  const { credits } = useChatApp();
  useEffect(() => {
    router.replace("/settings/billing");
    void credits.refresh();
  }, [router, credits]);
  return null;
}

/**
 * Ask the server about the checkout until its plan is written, a few
 * times: `active` once it is, `pending` when it still is not, `stopped`
 * when the page moved on meanwhile.
 */
async function waitForPlan(
  checkoutId: string,
  watch: { stopped: boolean },
): Promise<"active" | "pending" | "stopped"> {
  for (let attempt = 0; attempt < CONFIRM_TRIES; attempt += 1) {
    const result = await confirmCheckoutAction({ checkoutId }).catch(
      () => null,
    );
    if (watch.stopped) {
      return "stopped";
    }
    if (result?.ok && result.data.state === "active") {
      return "active";
    }
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_EVERY_MS));
    if (watch.stopped) {
      return "stopped";
    }
  }
  return "pending";
}

/**
 * Back from the checkout before the plan is written: ask the server about
 * this checkout until it is (the webhook usually wins; this is for when
 * it has not arrived yet), then show the page with the plan.
 */
function CheckoutReturn({ checkoutId }: { checkoutId: string }) {
  const t = useTranslations("settings.billing");
  const router = useAppRouter();
  const { credits } = useChatApp();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const watch = { stopped: false };
    void waitForPlan(checkoutId, watch).then((state) => {
      if (state === "active") {
        router.replace("/settings/billing");
        void credits.refresh();
      } else if (state === "pending") {
        setSlow(true);
      }
    });
    return () => {
      watch.stopped = true;
    };
  }, [checkoutId, router, credits]);

  return (
    <SettingsSection id="billing" title={t("title")}>
      <p
        role="status"
        className="flex items-center gap-2 text-muted-foreground text-sm"
      >
        {slow ? null : <Spinner size="sm" />}
        {slow ? t("stillProcessing") : t("confirming")}
      </p>
    </SettingsSection>
  );
}

"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  type BillingResult,
  type BillingSubscription,
  BillingView,
} from "@/components/billing/billing-view";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { SettingsSection } from "@/components/settings/settings-section";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { useAppRouter } from "@/i18n/use-app-router";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import type { ActionResult } from "@/lib/auth/action";
import {
  cancelPlanAction,
  changePlanAction,
  confirmCheckoutAction,
  confirmPackCheckoutAction,
  keepCurrentPlanAction,
  openPortalAction,
  resumePlanAction,
  setAutoTopUpAction,
  startCheckoutAction,
  startPackCheckoutAction,
  turnOffAutoTopUpAction,
} from "@/lib/billing/actions";
import type { AutoTopUpView } from "@/lib/billing/auto-top-up";
import { formatCredits } from "@/lib/credits/format";
import type { ReferralTerms } from "@/lib/referrals/limits";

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
  purchase,
  packs,
  autoTopUp,
  rewardMicros,
  referralTerms,
}: {
  subscription: BillingSubscription | null;
  /** Set when the browser has just come back from the checkout. */
  checkoutId: string | null;
  /** What that checkout was for. */
  purchase: "plan" | "credits";
  /** Credit packs are offered (a paid plan). */
  packs: boolean;
  /** Auto top-up as it stands; null: not offered. */
  autoTopUp: AutoTopUpView | null;
  /** Credits an invited user gets for subscribing; 0 when none. */
  rewardMicros: number;
  /** What inviting someone is worth; null while referrals are off. */
  referralTerms: ReferralTerms | null;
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

  if (checkoutId && purchase === "plan" && !subscription) {
    return <CheckoutReturn checkoutId={checkoutId} />;
  }
  return (
    <>
      {checkoutId && purchase === "credits" ? (
        <PackReturn checkoutId={checkoutId} />
      ) : null}
      {checkoutId && purchase === "plan" ? <CleanUrl /> : null}
      <BillingView
        subscription={subscription}
        rewardMicros={rewardMicros}
        referralTerms={referralTerms}
        onCheckout={async (choice) =>
          leaveFor(await startCheckoutAction(choice))
        }
        onChangePlan={async (choice) => changed(await changePlanAction(choice))}
        onKeepPlan={async () => changed(await keepCurrentPlanAction())}
        onCancel={async () => changed(await cancelPlanAction())}
        onResume={async () => changed(await resumePlanAction())}
        onPortal={async () => leaveFor(await openPortalAction())}
        {...(packs
          ? {
              onBuyPack: async (pack) =>
                leaveFor(await startPackCheckoutAction({ pack })),
            }
          : {})}
        {...(autoTopUp
          ? {
              autoTopUp: {
                view: autoTopUp,
                onSave: async (choice) => {
                  const result = await setAutoTopUpAction(choice);
                  if (result.ok && result.data.url) {
                    window.location.assign(result.data.url);
                    return { ok: true, leaving: true };
                  }
                  return changed(result);
                },
                onTurnOff: async () => changed(await turnOffAutoTopUpAction()),
              },
            }
          : {})}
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

/**
 * Back from a credit pack's checkout: the page shows as usual while the
 * server is asked about this checkout until its credits are in, then a
 * toast says how many were added (the buyer has just been away, on the
 * provider's page) and the meter refreshes.
 */
function PackReturn({ checkoutId }: { checkoutId: string }) {
  const t = useTranslations("settings.billing");
  const locale = useLocale();
  const router = useAppRouter();
  const { credits } = useChatApp();

  useEffect(() => {
    const watch = { stopped: false };
    void waitForPack(checkoutId, watch).then((result) => {
      if (result === "stopped") {
        return;
      }
      router.replace("/settings/billing");
      if (result === "pending") {
        toast.add({ title: t("stillProcessing") });
        return;
      }
      if (result === "done") {
        return;
      }
      void credits.refresh();
      toast.add({
        title: t("packs.added", {
          credits: formatCredits(
            result.credits * MICRO_CREDITS_PER_CREDIT,
            locale,
          ),
        }),
        type: "success",
      });
    });
    return () => {
      watch.stopped = true;
    };
  }, [checkoutId, router, credits, t, locale]);

  return null;
}

async function waitForPack(
  checkoutId: string,
  watch: { stopped: boolean },
): Promise<{ credits: number } | "done" | "pending" | "stopped"> {
  for (let attempt = 0; attempt < CONFIRM_TRIES; attempt += 1) {
    const result = await confirmPackCheckoutAction({ checkoutId }).catch(
      () => null,
    );
    if (watch.stopped) {
      return "stopped";
    }
    if (result?.ok && result.data.state === "added") {
      return { credits: result.data.credits };
    }
    if (result?.ok && result.data.state === "done") {
      return "done";
    }
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_EVERY_MS));
    if (watch.stopped) {
      return "stopped";
    }
  }
  return "pending";
}

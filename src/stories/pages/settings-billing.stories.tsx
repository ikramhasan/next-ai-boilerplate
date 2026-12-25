import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  type BillingResult,
  type BillingSubscription,
  BillingView,
} from "@/components/billing/billing-view";
import {
  SettingsNavItem,
  SettingsShell,
} from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import type { AutoTopUpView } from "@/lib/billing/auto-top-up";
import { isUpgrade } from "@/lib/billing/plans";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * Settings → Billing with a fake provider in the story: choosing a plan,
 * changing it (an upgrade at once, anything else at the period's end),
 * cancelling, resuming and buying a credit pack all work after a short
 * pause, like a round trip.
 * The states a subscription can be in each have a story, and one where
 * every change fails.
 */

const DATE = "January 16, 2027";

const ACTIVE: BillingSubscription = {
  plan: "pro",
  interval: "month",
  state: "active",
  periodEnd: "2027-01-16T00:00:00.000Z",
  periodEndLabel: DATE,
  pending: null,
};

function BillingTab() {
  const t = useTranslations("settings.shell");
  return <SettingsNavItem href="/settings/billing" label={t("billing")} />;
}

const ok = (): Promise<BillingResult> => later({ ok: true as const }, 600);

/** The page with the subscription kept in the story's state. */
function Fake({
  initial,
  failing = false,
}: {
  initial: BillingSubscription | null;
  /** Every change fails, like the provider being down. */
  failing?: boolean;
}) {
  const [subscription, setSubscription] = useState(initial);
  const [autoTopUp, setAutoTopUp] = useState<AutoTopUpView>({
    on: false,
    choice: null,
    hasCard: false,
    offReason: null,
    waiting: null,
    canChange: true,
  });
  const attempt = async (change: () => void): Promise<BillingResult> => {
    if (failing) {
      return later(
        { ok: false, error: "That didn't work. Try again in a moment." },
        600,
      );
    }
    await ok();
    change();
    return { ok: true };
  };
  return (
    <AppStoryFrame>
      <SettingsShell activeHref="/settings/billing" moreItems={<BillingTab />}>
        <BillingView
          subscription={subscription}
          // The real one leaves for the checkout; here the plan just starts.
          onCheckout={(choice) =>
            attempt(() => setSubscription({ ...ACTIVE, ...choice }))
          }
          onChangePlan={(choice) =>
            attempt(() =>
              setSubscription((current) => {
                if (!current) {
                  return current;
                }
                return isUpgrade(current, choice)
                  ? { ...current, ...choice, pending: null }
                  : { ...current, pending: choice };
              }),
            )
          }
          onKeepPlan={() =>
            attempt(() =>
              setSubscription(
                (current) => current && { ...current, pending: null },
              ),
            )
          }
          onCancel={() =>
            attempt(() =>
              setSubscription((current) =>
                current?.state === "active"
                  ? { ...current, state: "ending", pending: null }
                  : null,
              ),
            )
          }
          onResume={() =>
            attempt(() =>
              setSubscription(
                (current) => current && { ...current, state: "active" },
              ),
            )
          }
          onPortal={() => attempt(() => undefined)}
          // Offered while the plan is paid; the real one leaves for the
          // checkout.
          {...(subscription?.state === "active" ||
          subscription?.state === "ending"
            ? {
                onBuyPack: () => attempt(() => undefined),
                autoTopUp: {
                  view: autoTopUp,
                  onSave: (choice) =>
                    attempt(() =>
                      setAutoTopUp({
                        on: true,
                        choice,
                        hasCard: true,
                        offReason: null,
                        waiting: null,
                        canChange: true,
                      }),
                    ),
                  onTurnOff: () =>
                    attempt(() =>
                      setAutoTopUp((current) => ({
                        ...current,
                        on: false,
                        offReason: "user",
                      })),
                    ),
                },
              }
            : {})}
        />
      </SettingsShell>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description:
    "Billing settings: the plans to choose from, or the plan the user is on, what can be done with it, and credit packs to top it up.",
  layout: "fullscreen",
  stories: [
    { name: "No plan", render: () => <Fake initial={null} /> },
    { name: "Monthly", render: () => <Fake initial={ACTIVE} /> },
    {
      name: "Yearly",
      render: () => (
        <Fake initial={{ ...ACTIVE, plan: "max", interval: "year" }} />
      ),
    },
    {
      name: "A change is waiting",
      render: () => (
        <Fake
          initial={{ ...ACTIVE, pending: { plan: "plus", interval: "month" } }}
        />
      ),
    },
    {
      name: "Ending",
      render: () => <Fake initial={{ ...ACTIVE, state: "ending" }} />,
    },
    {
      name: "Payment failed",
      render: () => <Fake initial={{ ...ACTIVE, state: "payment-failed" }} />,
    },
    {
      name: "Paused",
      render: () => <Fake initial={{ ...ACTIVE, state: "paused" }} />,
    },
    {
      name: "Worst case",
      render: () => (
        <Fake
          initial={{
            ...ACTIVE,
            plan: "max",
            interval: "year",
            // A long date, as some languages write it.
            periodEndLabel: "Wednesday, 30 September 2027",
            pending: { plan: "plus", interval: "month" },
          }}
        />
      ),
    },
    { name: "Changes fail", render: () => <Fake initial={ACTIVE} failing /> },
  ],
};

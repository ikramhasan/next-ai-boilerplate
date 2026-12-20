"use client";

import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import {
  CreditMeter,
  CreditMeterCompact,
  CreditMeterCompactSkeleton,
  CreditMeterSkeleton,
} from "@/components/ui/credit-meter";
import { useSidebar } from "@/components/ui/sidebar";
import { Link } from "@/i18n/navigation";
import type { CreditMeterBalance } from "@/lib/credits/meter-state";

/*
 * The sidebar's credit meter, kept current without reloads and without
 * polling: the server renders the first balance, and `ChatAppProvider`'s
 * `credits` store refetches `/api/credits` when a turn ends (here or in
 * another tab: completed, stopped, failed, out of credits) and when the
 * tab becomes visible. Every copy of the meter (the sidebar, the phone
 * sheet) reads that one store. Full card in the expanded sidebar and the
 * phone sheet, a ring in the collapsed icon rail.
 */

function useCreditBalance(initial: CreditMeterBalance): CreditMeterBalance {
  const { credits } = useChatApp();
  useEffect(() => {
    credits.seed(initial);
  }, [credits, initial]);
  const shared = useSyncExternalStore(
    credits.subscribe,
    credits.get,
    () => null,
  );
  return shared ?? initial;
}

export function CreditMeterContainer({
  plan,
  initial,
  unlimited,
  plans,
  upgrade,
}: {
  plan: string;
  initial: CreditMeterBalance;
  unlimited: boolean;
  /** This deployment sells plans (decided on the server, per request). */
  plans: boolean;
  /** Offer them here: the user is on the Free plan. */
  upgrade: boolean;
}) {
  const balance = useCreditBalance(initial);
  const { credits } = useChatApp();
  useEffect(() => {
    credits.seedPlans(plans);
  }, [credits, plans]);
  return (
    <SidebarCreditMeter
      plan={plan}
      balance={balance}
      unlimited={unlimited}
      upgrade={upgrade}
    />
  );
}

/**
 * Both forms for the sidebar footer: the card when expanded (and in the
 * phone sheet), the ring in the collapsed rail. Presentational (stories
 * render it from fixtures).
 */
export function SidebarCreditMeter({
  plan,
  balance,
  unlimited = false,
  upgrade = false,
}: {
  plan: string;
  balance: CreditMeterBalance;
  unlimited?: boolean;
  /** Show the link to the plans (the Free plan, where plans are sold). */
  upgrade?: boolean;
}) {
  const { setOpen } = useSidebar();
  const t = useTranslations("shell.creditMeter");
  return (
    <>
      <CreditMeter
        plan={plan}
        unlimited={unlimited}
        {...balance}
        action={
          upgrade ? (
            <Link
              href="/settings/billing"
              data-slot="credit-meter-upgrade"
              // A 16px line of text: the hit area reaches past it.
              className="relative rounded-sm font-medium text-link outline-none after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline focus-visible:focus-ring"
            >
              {t("upgrade")}
            </Link>
          ) : null
        }
        className="group-data-[collapsible=icon]:hidden"
      />
      <CreditMeterCompact
        plan={plan}
        unlimited={unlimited}
        {...balance}
        // Opening the sidebar shows the full card.
        onClick={() => setOpen(true)}
        className="hidden group-data-[collapsible=icon]:inline-flex"
      />
    </>
  );
}

/** The slot's fallback: both forms' skeletons, each the size of its form. */
export function CreditMeterSlotSkeleton() {
  return (
    <>
      <CreditMeterSkeleton className="group-data-[collapsible=icon]:hidden" />
      <CreditMeterCompactSkeleton className="hidden group-data-[collapsible=icon]:flex" />
    </>
  );
}

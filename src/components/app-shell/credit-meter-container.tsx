"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import {
  CreditMeter,
  CreditMeterCompact,
  CreditMeterCompactSkeleton,
  CreditMeterSkeleton,
} from "@/components/ui/credit-meter";
import { useSidebar } from "@/components/ui/sidebar";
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
}: {
  plan: string;
  initial: CreditMeterBalance;
  unlimited: boolean;
}) {
  const balance = useCreditBalance(initial);
  return (
    <SidebarCreditMeter plan={plan} balance={balance} unlimited={unlimited} />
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
}: {
  plan: string;
  balance: CreditMeterBalance;
  unlimited?: boolean;
}) {
  const { setOpen } = useSidebar();
  return (
    <>
      <CreditMeter
        plan={plan}
        unlimited={unlimited}
        {...balance}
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

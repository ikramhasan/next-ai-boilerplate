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
import { trackInBrowser } from "@/lib/analytics/browser";
import {
  type CreditMeterBalance,
  isCreditMeterShort,
} from "@/lib/credits/meter-state";
import type { CreditOffer } from "@/lib/credits/plan";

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
  offer,
}: {
  plan: string;
  initial: CreditMeterBalance;
  unlimited: boolean;
  /** What the user is offered for more credits (decided on the server). */
  offer: CreditOffer;
}) {
  const balance = useCreditBalance(initial);
  const { credits } = useChatApp();
  useEffect(() => {
    credits.seedOffer(offer);
  }, [credits, offer]);
  return (
    <SidebarCreditMeter
      plan={plan}
      balance={balance}
      unlimited={unlimited}
      offer={offer}
    />
  );
}

const METER_LINK =
  // A 16px line of text: the hit area reaches past it.
  "relative rounded-sm font-medium text-link outline-none after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline focus-visible:focus-ring";

/**
 * The link at the end of the figures line: the plans, always, on the Free
 * plan; a credit pack on a paid plan, once credits run low.
 */
function meterLink(
  offer: CreditOffer,
  balance: CreditMeterBalance,
): "upgrade" | "buyCredits" | null {
  if (offer === "upgrade") {
    return "upgrade";
  }
  return offer === "buy-credits" && isCreditMeterShort(balance)
    ? "buyCredits"
    : null;
}

function MeterLink({ link }: { link: "upgrade" | "buyCredits" }) {
  const t = useTranslations("shell.creditMeter");
  return (
    <Link
      href={
        link === "upgrade" ? "/settings/billing" : "/settings/billing#credits"
      }
      data-slot={
        link === "upgrade" ? "credit-meter-upgrade" : "credit-meter-buy"
      }
      className={METER_LINK}
      onClick={() =>
        trackInBrowser(
          link === "upgrade" ? "upgrade_clicked" : "buy_credits_clicked",
          { from: "meter" },
        )
      }
    >
      {t(link)}
    </Link>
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
  offer = null,
}: {
  plan: string;
  balance: CreditMeterBalance;
  unlimited?: boolean;
  /** What to link to for more credits (`MeterAction`). */
  offer?: CreditOffer;
}) {
  const { setOpen } = useSidebar();
  const t = useTranslations("shell.creditMeter");
  const link = meterLink(offer, balance);
  return (
    <>
      <CreditMeter
        plan={plan}
        unlimited={unlimited}
        {...balance}
        action={link ? <MeterLink link={link} /> : null}
        {...(link ? { actionLabel: t(link) } : {})}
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

"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { formatPrice } from "@/lib/billing/format";
import { CREDIT_PACKS, PACK_IDS, type PackId } from "@/lib/billing/packs";
import { formatCredits } from "@/lib/credits/format";

/*
 * The credit packs side by side (stacked on a phone), shaped like the plan
 * cards: how many credits, the price, one button. A subscriber's top-up;
 * the billing page shows it under their plan.
 */

export function PackPicker({
  busy,
  onBuy,
}: {
  /** The pack being worked on: its button spins, the others wait. */
  busy: PackId | null;
  onBuy: (pack: PackId) => void;
}) {
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {PACK_IDS.map((id) => (
        <PackCard
          key={id}
          pack={id}
          isBusy={busy === id}
          disabled={busy !== null}
          onBuy={onBuy}
        />
      ))}
    </ul>
  );
}

function PackCard({
  pack,
  isBusy,
  disabled,
  onBuy,
}: {
  pack: PackId;
  isBusy: boolean;
  disabled: boolean;
  onBuy: (pack: PackId) => void;
}) {
  const t = useTranslations("settings.billing.packs");
  const locale = useLocale();
  const { credits, priceCents } = CREDIT_PACKS[pack];
  const amount = formatCredits(credits * MICRO_CREDITS_PER_CREDIT, locale);
  const price = formatPrice(priceCents, locale);
  return (
    <li
      data-slot="credit-pack"
      data-pack={pack}
      className="flex flex-col gap-4 rounded-2xl bg-surface-secondary p-4 text-foreground"
    >
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-2xl tabular-nums tracking-tight">
          {t.rich("amount", {
            credits: amount,
            unit: (chunks) => (
              <span className="font-normal text-muted-foreground text-sm tracking-normal">
                {chunks}
              </span>
            ),
          })}
        </p>
        <p className="text-muted-foreground text-sm tabular-nums">{price}</p>
      </div>
      <Button
        variant="tertiary"
        disabled={disabled}
        aria-label={t("buyLabel", { credits: amount, price })}
        onClick={() => onBuy(pack)}
        className="w-full"
      >
        {isBusy ? <Spinner size="sm" /> : null}
        {t("buy")}
      </Button>
    </li>
  );
}

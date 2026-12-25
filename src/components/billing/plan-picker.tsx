"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { formatPrice } from "@/lib/billing/format";
import {
  type BillingInterval,
  isBillingInterval,
  PLAN_IDS,
  PLANS,
  type PlanChoice,
  sameChoice,
} from "@/lib/billing/plans";
import { formatCredits } from "@/lib/credits/format";

/*
 * The three plans side by side (stacked on a phone), with a
 * monthly / yearly switch. Each is a name, a price, its credits and one
 * button; the plan the user is on says so instead, and a yearly price
 * carries the "2 months free" offer. Used on the billing page for someone
 * without a plan and in the "Change plan" dialog.
 */

export function PlanPicker({
  current = null,
  busy = null,
  action,
  onChoose,
}: {
  /** The plan the user is on; null without one. */
  current?: PlanChoice | null;
  /** The choice being worked on: its button spins, the others wait. */
  busy?: PlanChoice | null;
  /** The button's word: "Upgrade" without a plan, "Switch" with one. */
  action: "upgrade" | "switch";
  onChoose: (choice: PlanChoice) => void;
}) {
  const t = useTranslations("settings.billing");
  const [period, setPeriod] = useState<BillingInterval>(
    current?.interval ?? "month",
  );
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        aria-label={t("intervalLabel")}
        value={[period]}
        onValueChange={(values: unknown[]) => {
          // One is always chosen: pressing the chosen one changes nothing.
          const next = values.find((value) => value !== period);
          if (isBillingInterval(next)) {
            setPeriod(next);
          }
        }}
        spacing={1}
        variant="ghost"
        size="sm"
        className="w-fit rounded-3xl bg-surface-secondary p-1"
      >
        <ToggleGroupItem value="month">{t("monthly")}</ToggleGroupItem>
        <ToggleGroupItem value="year">{t("yearly")}</ToggleGroupItem>
      </ToggleGroup>
      <ul className="grid gap-3 sm:grid-cols-3">
        {PLAN_IDS.map((id) => {
          const choice: PlanChoice = { plan: id, interval: period };
          return (
            <PlanCard
              key={id}
              choice={choice}
              isCurrent={current !== null && sameChoice(current, choice)}
              isBusy={busy !== null && sameChoice(busy, choice)}
              disabled={busy !== null}
              action={action}
              onChoose={onChoose}
            />
          );
        })}
      </ul>
    </div>
  );
}

function PlanCard({
  choice,
  isCurrent,
  isBusy,
  disabled,
  action,
  onChoose,
}: {
  choice: PlanChoice;
  isCurrent: boolean;
  isBusy: boolean;
  /** Something is being worked on: no plan can be chosen meanwhile. */
  disabled: boolean;
  action: "upgrade" | "switch";
  onChoose: (choice: PlanChoice) => void;
}) {
  const t = useTranslations("settings.billing");
  const locale = useLocale();
  const plan = PLANS[choice.plan];
  const yearly = choice.interval === "year";
  return (
    <li
      data-slot="plan"
      data-plan={plan.id}
      data-current={isCurrent || undefined}
      className={cn(
        "flex flex-col gap-4 rounded-2xl bg-surface-secondary p-4 text-foreground",
        isCurrent && "inset-ring inset-ring-primary/40",
      )}
    >
      <div className="flex flex-col gap-1">
        {/* The yearly offer sits on the yearly price it describes. */}
        <div className="flex min-h-6 items-center justify-between gap-2">
          <h3 className="font-medium text-sm">{plan.name}</h3>
          {yearly ? (
            <Badge variant="soft" color="success" size="sm">
              {t("yearlyBadge")}
            </Badge>
          ) : null}
        </div>
        <p className="font-semibold text-2xl tabular-nums tracking-tight">
          {formatPrice(plan.priceCents[choice.interval], locale)}
          <span className="ms-1 font-normal text-muted-foreground text-sm tracking-normal">
            {t(yearly ? "yearSuffix" : "monthSuffix")}
          </span>
        </p>
        <p className="text-muted-foreground text-sm tabular-nums">
          {t("credits", {
            credits: formatCredits(
              plan.creditsPerMonth * MICRO_CREDITS_PER_CREDIT,
              locale,
            ),
          })}
        </p>
      </div>
      <Button
        variant={isCurrent ? "tertiary" : "default"}
        disabled={isCurrent || disabled}
        aria-label={
          isCurrent
            ? undefined
            : t(action === "upgrade" ? "upgradeTo" : "switchTo", {
                plan: plan.name,
              })
        }
        onClick={() => onChoose(choice)}
        className="w-full"
      >
        {isBusy ? <Spinner size="sm" /> : null}
        {isCurrent ? t("current") : t(action)}
      </Button>
    </li>
  );
}

"use client";

import { CircleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  type AutoTopUpChoice,
  type AutoTopUpView,
  choiceForPack,
  DEFAULT_TOP_UP,
  isWorthTelling,
  limitsFor,
  thresholdsFor,
} from "@/lib/billing/auto-top-up";
import { formatPrice } from "@/lib/billing/format";
import { CREDIT_PACKS, PACK_IDS, type PackId } from "@/lib/billing/packs";
import { formatCredits } from "@/lib/credits/format";
import type { BillingResult } from "./billing-view";

/*
 * Settings → Billing, "Auto top-up": a switch and what it does. Turning it
 * on asks for the three things the user decides (which pack, at what
 * balance, how much a month at most) and says what the card is charged;
 * turning it off happens at once, with nothing to confirm.
 */

export interface AutoTopUpCardProps {
  view: AutoTopUpView;
  /** Turn on or change; `leaving`: the browser is going to a checkout. */
  onSave: (
    choice: AutoTopUpChoice & { newCard: boolean },
  ) => Promise<BillingResult & { leaving?: boolean }>;
  onTurnOff: () => Promise<BillingResult>;
}

export function AutoTopUpCard({ view, onSave, onTurnOff }: AutoTopUpCardProps) {
  const t = useTranslations("settings.billing.autoTopUp");
  const generic = useTranslations("errors")("generic");
  const [open, setOpen] = useState(false);
  // The view it was turned off from: off until the page brings a new one.
  const [turnedOff, setTurnedOff] = useState<AutoTopUpView | null>(null);
  const turningOff = turnedOff === view;

  async function turnOff() {
    setTurnedOff(view);
    const result = await onTurnOff().catch(() => ({
      ok: false as const,
      error: generic,
    }));
    if (!result.ok) {
      setTurnedOff(null);
      toast.add({ title: result.error, type: "error" });
    }
  }

  return (
    <SettingsSection id="auto-top-up" title={t("title")}>
      <div className="flex items-center justify-between gap-4">
        <Status view={view} />
        <div className="flex shrink-0 items-center gap-2">
          {view.on && view.canChange ? (
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              {t("edit")}
            </Button>
          ) : null}
          <Switch
            aria-label={t("switchLabel")}
            checked={view.on && !turningOff}
            disabled={turningOff}
            onCheckedChange={(on) => {
              if (on) {
                setOpen(true);
              } else {
                void turnOff();
              }
            }}
          />
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-100">
          <TopUpForm
            view={view}
            onSave={onSave}
            onDone={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

/** What it does while on; why it stopped, when the user did not stop it. */
function Status({ view }: { view: AutoTopUpView }) {
  const t = useTranslations("settings.billing.autoTopUp");
  const locale = useLocale();
  if (!view.on) {
    const { offReason } = view;
    return offReason && offReason !== "plan" && isWorthTelling(offReason) ? (
      <p
        data-slot="auto-top-up-reason"
        className="flex min-w-0 items-center gap-1.5 text-danger text-sm"
      >
        <CircleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
        {t(`reasons.${offReason as Exclude<typeof offReason, "user">}`)}
      </p>
    ) : (
      <p className="text-muted-foreground text-sm">{t("off")}</p>
    );
  }
  if (!view.choice) {
    return null;
  }
  const { pack, threshold, monthlyLimitCents } = view.choice;
  const { credits, priceCents } = CREDIT_PACKS[pack];
  return (
    <div
      data-slot="auto-top-up-summary"
      className="flex min-w-0 flex-col gap-0.5 text-sm tabular-nums"
    >
      <p className="text-pretty">
        {t("summary", {
          credits: formatCredits(credits * MICRO_CREDITS_PER_CREDIT, locale),
          price: formatPrice(priceCents, locale),
          threshold: formatCredits(
            threshold * MICRO_CREDITS_PER_CREDIT,
            locale,
          ),
        })}
      </p>
      <p className="text-muted-foreground">
        {view.waiting
          ? t(`waiting.${view.waiting}`)
          : t("limitLine", { limit: formatPrice(monthlyLimitCents, locale) })}
      </p>
    </div>
  );
}

function TopUpForm({
  view,
  onSave,
  onDone,
}: {
  view: AutoTopUpView;
  onSave: AutoTopUpCardProps["onSave"];
  onDone: () => void;
}) {
  const t = useTranslations("settings.billing.autoTopUp");
  const generic = useTranslations("errors")("generic");
  const locale = useLocale();
  const [choice, setChoice] = useState(view.choice ?? DEFAULT_TOP_UP);
  const [busy, setBusy] = useState<"save" | "card" | null>(null);

  const amount = (credits: number) =>
    formatCredits(credits * MICRO_CREDITS_PER_CREDIT, locale);
  const chosen = CREDIT_PACKS[choice.pack];
  const words = {
    credits: amount(chosen.credits),
    price: formatPrice(chosen.priceCents, locale),
  };

  async function save(newCard: boolean) {
    setBusy(newCard ? "card" : "save");
    const result = await onSave({ ...choice, newCard }).catch(() => ({
      ok: false as const,
      error: generic,
      leaving: false,
    }));
    if (result.ok && result.leaving) {
      // Busy until the page unloads for the checkout.
      return;
    }
    setBusy(null);
    if (result.ok) {
      onDone();
    } else {
      toast.add({ title: result.error, type: "error" });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <FieldGroup>
          <Choice
            label={t("pack")}
            value={choice.pack}
            onChange={(pack) => setChoice(choiceForPack(choice, pack))}
            options={PACK_IDS.map((id) => ({
              value: id,
              label: t("packOption", {
                credits: amount(CREDIT_PACKS[id].credits),
                price: formatPrice(CREDIT_PACKS[id].priceCents, locale),
              }),
            }))}
          />
          <Choice
            label={t("threshold")}
            value={choice.threshold}
            onChange={(threshold) => setChoice({ ...choice, threshold })}
            options={thresholdsFor(choice.pack).map((credits) => ({
              value: credits,
              label: t("thresholdOption", { credits: amount(credits) }),
            }))}
          />
          <Choice
            label={t("limit")}
            value={choice.monthlyLimitCents}
            onChange={(monthlyLimitCents) =>
              setChoice({ ...choice, monthlyLimitCents })
            }
            options={limitsFor(choice.pack).map((cents) => ({
              value: cents,
              label: formatPrice(cents, locale),
            }))}
          />
          <p className="text-pretty text-muted-foreground text-sm tabular-nums">
            {view.hasCard ? t("savedCard", words) : t("firstPurchase", words)}
          </p>
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        {view.hasCard ? (
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void save(true)}
          >
            {busy === "card" ? <Spinner size="sm" /> : null}
            {t("anotherCard")}
          </Button>
        ) : null}
        <Button disabled={busy !== null} onClick={() => void save(false)}>
          {busy === "save" ? <Spinner size="sm" /> : null}
          {view.hasCard ? t(view.on ? "save" : "turnOn") : t("continue")}
        </Button>
      </DialogFooter>
    </>
  );
}

function Choice<T extends PackId | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="w-full tabular-nums">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

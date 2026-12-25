"use client";

import { cn } from "cn";
import {
  CircleAlertIcon,
  GiftIcon,
  MoreHorizontalIcon,
  ReceiptTextIcon,
  XIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { ReferralOffer } from "@/components/referrals/referral-offer";
import { SettingsSection } from "@/components/settings/settings-section";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Link } from "@/i18n/navigation";
import {
  CANCEL_REASONS,
  type CancelReason,
  MAX_CANCEL_COMMENT_CHARS,
} from "@/lib/billing/cancel-answer";
import { formatPrice } from "@/lib/billing/format";
import type { PackId } from "@/lib/billing/packs";
import { isUpgrade, PLANS, type PlanChoice } from "@/lib/billing/plans";
import type { BillingSubscriptionView } from "@/lib/billing/types";
import { formatCredits } from "@/lib/credits/format";
import type { ReferralTerms } from "@/lib/referrals/limits";
import { PackPicker } from "./pack-picker";
import { PlanPicker } from "./plan-picker";

/*
 * Settings → Billing. Without a plan: the three plans to choose from.
 * With one: the plan, its price, when it renews (or ends, or that the
 * payment failed), and what can be done about it (one button for the
 * thing that matters now, the rest in a menu); and, while the plan is
 * paid, a second card of credit packs to top it up with.
 *
 * Every change goes to the server through the handlers (server actions on
 * the page, fakes in stories) and shows once the page has the new state;
 * a failure says why in a toast.
 */

/** A handler's outcome; `error` is already in the viewer's language. */
export type BillingResult = { ok: true } | { ok: false; error: string };

export type BillingSubscription = BillingSubscriptionView & {
  /** `periodEnd` as a date in the viewer's language and time zone. */
  periodEndLabel: string;
};

export interface BillingViewProps {
  subscription: BillingSubscription | null;
  /** Start a checkout; on success the browser leaves for it. */
  onCheckout: (choice: PlanChoice) => Promise<BillingResult>;
  onChangePlan: (choice: PlanChoice) => Promise<BillingResult>;
  /** Drop a change that was waiting for the period's end. */
  onKeepPlan: () => Promise<BillingResult>;
  /** End the plan; the answer to why may be empty. */
  onCancel: (answer: {
    reasons: CancelReason[];
    comment: string;
  }) => Promise<BillingResult>;
  onResume: () => Promise<BillingResult>;
  /** Open the provider's portal; on success the browser leaves for it. */
  onPortal: () => Promise<BillingResult>;
  /**
   * Buy a credit pack; on success the browser leaves for the checkout.
   * Absent: no packs are offered (no plan, or one that is not paid).
   */
  onBuyPack?: (pack: PackId) => Promise<BillingResult>;
  /** Credits an invited user gets for subscribing; 0 when none. */
  rewardMicros?: number;
  /** What inviting someone is worth; absent while referrals are off. */
  referralTerms?: Pick<
    ReferralTerms,
    "referrerRewardMicros" | "inviteeRewardMicros"
  > | null;
}

/** A handler that threw (offline, a crashed action) as a failed result. */
async function settled(
  work: () => Promise<BillingResult>,
  generic: string,
): Promise<BillingResult> {
  try {
    return await work();
  } catch {
    return { ok: false, error: generic };
  }
}

export function BillingView(props: BillingViewProps) {
  const t = useTranslations("settings.billing");
  return (
    <>
      <SettingsSection id="billing" title={t("title")}>
        {props.subscription ? (
          <CurrentPlan {...props} subscription={props.subscription} />
        ) : (
          <>
            {props.rewardMicros ? (
              <ReferralReward micros={props.rewardMicros} />
            ) : null}
            <ChoosePlan onCheckout={props.onCheckout} />
          </>
        )}
      </SettingsSection>
      {props.subscription && props.onBuyPack ? (
        <BuyCredits onBuyPack={props.onBuyPack} />
      ) : null}
      {props.referralTerms ? <InviteFriends {...props.referralTerms} /> : null}
    </>
  );
}

/** Someone invited them: what subscribing adds. */
function ReferralReward({ micros }: { micros: number }) {
  const t = useTranslations("referrals.billing");
  const locale = useLocale();
  return (
    <p className="flex items-center gap-2 text-sm">
      <GiftIcon aria-hidden className="size-4 shrink-0 text-primary" />
      {t("reward", { amount: formatCredits(micros, locale) })}
    </p>
  );
}

/**
 * Shown where people come when credits run out, and right after
 * subscribing: the two moments inviting someone makes sense.
 */
function InviteFriends(terms: {
  referrerRewardMicros: number;
  inviteeRewardMicros: number;
}) {
  const t = useTranslations("referrals");
  return (
    <SettingsSection id="invite" title={t("title")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-pretty text-muted-foreground text-sm">
          <ReferralOffer {...terms} />
        </p>
        <Link
          href="/referrals"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          {t("billing.invite")}
        </Link>
      </div>
    </SettingsSection>
  );
}

/** The packs: one click leaves for the checkout, nothing to confirm here. */
function BuyCredits({
  onBuyPack,
}: {
  onBuyPack: NonNullable<BillingViewProps["onBuyPack"]>;
}) {
  const t = useTranslations("settings.billing.packs");
  const generic = useTranslations("errors")("generic");
  const [busy, setBusy] = useState<PackId | null>(null);
  return (
    <SettingsSection id="credits" title={t("title")}>
      <PackPicker
        busy={busy}
        onBuy={(pack) => {
          setBusy(pack);
          void settled(() => onBuyPack(pack), generic).then((result) => {
            // On success the page is on its way to the checkout.
            if (!result.ok) {
              setBusy(null);
              toast.add({ title: result.error, type: "error" });
            }
          });
        }}
      />
    </SettingsSection>
  );
}

function ChoosePlan({ onCheckout }: Pick<BillingViewProps, "onCheckout">) {
  const generic = useTranslations("errors")("generic");
  const [busy, setBusy] = useState<PlanChoice | null>(null);
  return (
    <PlanPicker
      action="upgrade"
      busy={busy}
      onChoose={(choice) => {
        setBusy(choice);
        void settled(() => onCheckout(choice), generic).then((result) => {
          // On success the page is on its way to the checkout: keep the
          // button busy until it unloads.
          if (!result.ok) {
            setBusy(null);
            toast.add({ title: result.error, type: "error" });
          }
        });
      }}
    />
  );
}

type Work = "resume" | "keep" | "portal" | null;

function CurrentPlan({
  subscription,
  onChangePlan,
  onKeepPlan,
  onCancel,
  onResume,
  onPortal,
}: BillingViewProps & { subscription: BillingSubscription }) {
  const t = useTranslations("settings.billing");
  const generic = useTranslations("errors")("generic");
  const [working, setWorking] = useState<Work>(null);
  const [changing, setChanging] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const { state, pending } = subscription;
  const plan = PLANS[subscription.plan];
  const date = subscription.periodEndLabel;

  async function run(
    kind: Exclude<Work, null>,
    work: () => Promise<BillingResult>,
  ) {
    setWorking(kind);
    const result = await settled(work, generic);
    // Leaving for the portal: stay busy until the page unloads.
    if (!(result.ok && kind === "portal")) {
      setWorking(null);
    }
    if (!result.ok) {
      toast.add({ title: result.error, type: "error" });
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <PlanSummary subscription={subscription} />
        <div className="flex items-center gap-1.5">
          <PrimaryAction
            state={state}
            working={working}
            onChange={() => setChanging(true)}
            onResume={() => void run("resume", onResume)}
            onPortal={() => void run("portal", onPortal)}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon" aria-label={t("more")} />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={working !== null}
                onClick={() => void run("portal", onPortal)}
              >
                <ReceiptTextIcon />
                {t("managePayment")}
              </DropdownMenuItem>
              {state === "ending" ? null : (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setCancelling(true)}
                >
                  <XIcon />
                  {t("cancel")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {pending ? (
        <div
          data-slot="billing-pending"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-surface-secondary py-2 ps-4 pe-2 text-sm"
        >
          <p className="min-w-0 flex-1 text-pretty">
            {t("pendingChange", { plan: PLANS[pending.plan].name, date })}
          </p>
          <Button
            variant="ghost"
            size="sm"
            disabled={working !== null}
            onClick={() => void run("keep", onKeepPlan)}
          >
            {working === "keep" ? <Spinner size="sm" /> : null}
            {t("keepPlan", { plan: plan.name })}
          </Button>
        </div>
      ) : null}

      <ChangePlanDialog
        open={changing}
        onOpenChange={setChanging}
        current={{ plan: subscription.plan, interval: subscription.interval }}
        date={date}
        onChangePlan={onChangePlan}
      />
      <CancelDialog
        open={cancelling}
        onOpenChange={setCancelling}
        planName={plan.name}
        // A paid plan runs to its period's end; any other ends now.
        date={state === "active" ? date : null}
        onCancel={onCancel}
      />
    </>
  );
}

/** The plan, its price, and the one thing to know about it right now. */
function PlanSummary({ subscription }: { subscription: BillingSubscription }) {
  const t = useTranslations("settings.billing");
  const locale = useLocale();
  const { state, interval } = subscription;
  const plan = PLANS[subscription.plan];
  const date = subscription.periodEndLabel;
  const statusText: Record<BillingSubscription["state"], string> = {
    active: t("renews", { date }),
    ending: t("ends", { date }),
    "payment-failed": t("paymentFailed"),
    paused: t("paused"),
  };
  const failed = state === "payment-failed";
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p
        data-slot="billing-plan"
        className="font-semibold text-xl tracking-tight"
      >
        {plan.name}
      </p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-sm tabular-nums">
        <span>
          {t(interval === "month" ? "perMonth" : "perYear", {
            price: formatPrice(plan.priceCents[interval], locale),
          })}
        </span>
        <span aria-hidden="true">·</span>
        <span
          data-slot="billing-status"
          data-state={state}
          className={cn(
            "inline-flex items-center gap-1",
            failed && "font-medium text-danger",
          )}
        >
          {failed ? (
            <CircleAlertIcon aria-hidden="true" className="size-3.5" />
          ) : null}
          {statusText[state]}
        </span>
      </p>
    </div>
  );
}

/** The one button for what matters now; none while the plan is paused. */
function PrimaryAction({
  state,
  working,
  onChange,
  onResume,
  onPortal,
}: {
  state: BillingSubscription["state"];
  working: Work;
  onChange: () => void;
  onResume: () => void;
  onPortal: () => void;
}) {
  const t = useTranslations("settings.billing");
  if (state === "active") {
    return (
      <Button variant="tertiary" onClick={onChange}>
        {t("changePlan")}
      </Button>
    );
  }
  if (state === "ending") {
    return (
      <Button disabled={working !== null} onClick={onResume}>
        {working === "resume" ? <Spinner size="sm" /> : null}
        {t("resume")}
      </Button>
    );
  }
  if (state === "payment-failed") {
    return (
      <Button disabled={working !== null} onClick={onPortal}>
        {working === "portal" ? <Spinner size="sm" /> : null}
        {t("updateCard")}
      </Button>
    );
  }
  return null;
}

/**
 * "Cancel plan": when it ends, and why they are leaving if they care to
 * say. The answer is kept here until a cancellation went through, so one
 * that failed can be sent again as it was.
 */
function CancelDialog({
  open,
  onOpenChange,
  planName,
  date,
  onCancel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planName: string;
  /** When the plan ends; null: at once. */
  date: string | null;
  onCancel: BillingViewProps["onCancel"];
}) {
  const t = useTranslations("settings.billing");
  const generic = useTranslations("errors")("generic");
  const whyId = useId();
  const [reasons, setReasons] = useState<CancelReason[]>([]);
  const [comment, setComment] = useState("");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-100">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("cancelTitle", { plan: planName })}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody className="flex flex-col gap-4">
          <p className="text-pretty">
            {date ? t("cancelBody", { date }) : t("cancelNowBody")}
          </p>
          <div className="flex flex-col gap-2 text-foreground">
            <p id={whyId} className="font-medium">
              {t("cancelWhy.label")}
            </p>
            <ToggleGroup
              multiple
              size="sm"
              spacing={1.5}
              aria-labelledby={whyId}
              value={reasons}
              onValueChange={(values: unknown[]) =>
                setReasons(
                  CANCEL_REASONS.filter((reason) => values.includes(reason)),
                )
              }
              className="flex-wrap justify-start"
            >
              {CANCEL_REASONS.map((reason) => (
                <ToggleGroupItem key={reason} value={reason}>
                  {t(`cancelWhy.reasons.${reason}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Textarea
              rows={2}
              variant="secondary"
              // Their words stay out of session recordings too.
              data-replay="hide"
              aria-label={t("cancelWhy.comment")}
              placeholder={t("cancelWhy.comment")}
              maxLength={MAX_CANCEL_COMMENT_CHARS}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              className="field-sizing-content max-h-32 min-h-16 resize-none [overflow-wrap:anywhere]"
            />
          </div>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
          <AlertDialogCancel
            variant="destructive"
            onClick={() => {
              void settled(() => onCancel({ reasons, comment }), generic).then(
                (result) => {
                  if (result.ok) {
                    setReasons([]);
                    setComment("");
                  } else {
                    toast.add({ title: result.error, type: "error" });
                  }
                },
              );
            }}
          >
            {t("cancel")}
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * "Change plan": the plans, then one sentence saying what choosing this
 * one does (charged now, or changed when the period ends) before it
 * happens. One dialog, two steps; Back returns to the plans.
 */
function ChangePlanDialog({
  open,
  onOpenChange,
  current,
  date,
  onChangePlan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: PlanChoice;
  date: string;
  onChangePlan: BillingViewProps["onChangePlan"];
}) {
  const t = useTranslations("settings.billing");
  const tc = useTranslations("common.actions");
  const generic = useTranslations("errors")("generic");
  const [chosen, setChosen] = useState<PlanChoice | null>(null);
  const [busy, setBusy] = useState(false);

  function close(next: boolean) {
    if (busy) {
      return;
    }
    onOpenChange(next);
    if (!next) {
      setChosen(null);
    }
  }

  async function confirm(choice: PlanChoice) {
    setBusy(true);
    const result = await settled(() => onChangePlan(choice), generic);
    setBusy(false);
    if (result.ok) {
      onOpenChange(false);
      setChosen(null);
    } else {
      toast.add({ title: result.error, type: "error" });
    }
  }

  const now = chosen ? isUpgrade(current, chosen) : false;
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className={chosen ? "sm:max-w-100" : "sm:max-w-2xl"}>
        {chosen ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {t(now ? "upgradeTitle" : "laterTitle", {
                  plan: PLANS[chosen.plan].name,
                })}
              </DialogTitle>
            </DialogHeader>
            <DialogBody>
              <p className="text-pretty">
                {now ? t("upgradeBody") : t("laterBody", { date })}
              </p>
            </DialogBody>
            <DialogFooter>
              <Button
                variant="tertiary"
                disabled={busy}
                onClick={() => setChosen(null)}
              >
                {tc("back")}
              </Button>
              <Button disabled={busy} onClick={() => void confirm(chosen)}>
                {busy ? <Spinner size="sm" /> : null}
                {t(now ? "upgrade" : "changePlan")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("changePlan")}</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <PlanPicker
                action="switch"
                current={current}
                onChoose={setChosen}
              />
            </DialogBody>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

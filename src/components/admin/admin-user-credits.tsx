"use client";

import { cn } from "cn";
import {
  CoinsIcon,
  CreditCardIcon,
  GiftIcon,
  HourglassIcon,
  MinusIcon,
  PlusIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { adjustUserCredits } from "@/lib/admin/actions";
import type { AdminUserCredits } from "@/lib/admin/user-detail";
import {
  MAX_CREDIT_ADJUSTMENT_CREDITS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { toAsciiDigits } from "./admin-format";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * One account's credits: what is left, granted and used (as recorded:
 * looking never issues the sign-up grant), whether the sign-up grant was
 * issued yet, every grant with its reason and author, and the adjustment
 * (add or remove whole credits, reason required), which asks first and
 * says exactly what happens to the balance. Credits only: no message
 * text, no chat data.
 */

export interface AdminUserCreditsHandlers {
  adjustUserCredits: typeof adjustUserCredits;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminUserCreditsHandlers = { adjustUserCredits };

type CreditsT = ReturnType<typeof useTranslations<"admin.userCredits">>;

/** Nano-dollars in one credit, for "1 credit is $0.01". */
const NANO_USD_PER_CREDIT = 10_000_000;

/** `250 credits`, `1 credit`. */
function creditsLabel(t: CreditsT, format: AdminFormat, micros: number) {
  return t("amount", {
    amount: format.credits(micros),
    count: Math.abs(micros) / MICRO_CREDITS_PER_CREDIT,
  });
}

/** A signed amount: `+500`, `−250` (`formatCredits`' minus), `0`. */
function signed(format: AdminFormat, micros: number): string {
  return micros > 0 ? `+${format.credits(micros)}` : format.credits(micros);
}

export function AdminUserCreditsPanel({
  credits,
  target,
  signupCreditMicros,
  adminEmail,
  disabledReason,
  now,
  handlers = SERVER_ACTIONS,
}: {
  credits: AdminUserCredits;
  target: { id: string; name: string; email: string; admin: boolean };
  /** The sign-up grant in force now (what an unissued grant would be). */
  signupCreditMicros: number;
  adminEmail?: string;
  /** Why credits cannot be changed here (an admin, yourself); null: allowed. */
  disabledReason: string | null;
  now: Date | number;
  handlers?: AdminUserCreditsHandlers;
}) {
  const t = useTranslations("admin.userCredits");
  const tErrors = useTranslations("errors");
  const format = useAdminFormat();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });
  const { balance } = credits;
  const empty = balance.remainingMicros <= 0;
  const who = target.name.trim() || target.email;

  async function adjust(
    amountCredits: number,
    reason: string,
  ): Promise<string | null> {
    try {
      const result = await runSudo(() =>
        handlers.adjustUserCredits({
          userId: target.id,
          credits: amountCredits,
          reason,
        }),
      );
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      const amount = creditsLabel(
        t,
        format,
        Math.abs(result.data.amountMicros),
      );
      toast.add({
        type: "success",
        title:
          result.data.amountMicros > 0
            ? t("addedToast", { amount, who })
            : t("removedToast", { amount, who }),
        description: t("remainingToast", {
          amount: creditsLabel(t, format, result.data.remainingMicros),
        }),
      });
      setOpen(false);
      router.refresh();
      return null;
    } catch {
      return tErrors("generic");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Widget data-testid="admin-user-credits">
        <WidgetHeader>
          <WidgetTitle>{t("balance")}</WidgetTitle>
          <WidgetDescription>
            {t("oneCredit", { cent: format.cost(NANO_USD_PER_CREDIT) })}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground text-xs">
                {t("remaining")}
              </span>
              <span
                className={cn(
                  "font-semibold text-4xl tabular-nums tracking-tight [overflow-wrap:anywhere]",
                  empty ? "text-danger-soft-foreground" : "text-foreground",
                )}
                data-testid="admin-credits-remaining"
              >
                {format.credits(balance.remainingMicros)}
              </span>
              {empty ? (
                <span className="text-pretty text-danger-soft-foreground text-xs">
                  {t("emptyNote", {
                    state: balance.remainingMicros < 0 ? "below" : "none",
                    admin: target.admin ? "yes" : "no",
                  })}
                </span>
              ) : null}
            </div>
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <Button
                variant="tertiary"
                disabled={disabledReason !== null}
                onClick={() => setOpen(true)}
              >
                <CoinsIcon aria-hidden />
                {t("adjust")}
              </Button>
              {disabledReason ? (
                <p className="max-w-xs text-pretty text-muted-foreground text-xs sm:text-end">
                  {disabledReason}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-separator border-t pt-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">{t("granted")}</dt>
              <dd className="font-semibold text-foreground text-xl tabular-nums tracking-tight [overflow-wrap:anywhere]">
                {format.credits(balance.grantedMicros)}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">{t("used")}</dt>
              <dd className="font-semibold text-foreground text-xl tabular-nums tracking-tight [overflow-wrap:anywhere]">
                {format.credits(balance.usedMicros)}
              </dd>
            </div>
          </dl>
          {credits.signupGrantIssued ? null : (
            <div
              className="flex gap-3 rounded-2xl bg-surface-secondary p-3 text-sm"
              data-testid="admin-credits-no-signup"
            >
              <HourglassIcon
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <p className="text-pretty text-muted-foreground">
                {t.rich("noSignupGrant", {
                  amount: creditsLabel(t, format, signupCreditMicros),
                  strong: (chunks) => (
                    <span className="font-medium text-foreground">
                      {chunks}
                    </span>
                  ),
                })}
              </p>
            </div>
          )}
        </WidgetContent>
      </Widget>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>{t("grants")}</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {t("grantsCount", { count: credits.grantsTotal })}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {credits.grants.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>{t("grantsEmptyTitle")}</EmptyTitle>
                <EmptyDescription>
                  {t("grantsEmptyDescription")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ol className="flex flex-col" aria-label={t("grantsLabel")}>
              {credits.grants.map((grant) => (
                <GrantRow key={grant.id} grant={grant} now={now} />
              ))}
            </ol>
          )}
        </WidgetContent>
        {credits.grantsTotal > credits.grants.length ? (
          <p className="px-4 pt-1 pb-3 text-muted-foreground text-xs">
            {t("showingRecent", { count: credits.grants.length })}
          </p>
        ) : null}
      </Widget>
      <AdjustDialog
        open={open}
        onOpenChange={setOpen}
        who={who}
        email={target.email}
        remainingMicros={balance.remainingMicros}
        onAdjust={adjust}
      />
      {dialog}
    </div>
  );
}

/** What the adjustment does to the balance, in words. */
function adjustEffect(
  t: CreditsT,
  format: AdminFormat,
  direction: "add" | "remove",
  micros: number,
  who: string,
  remainingMicros: number,
): string {
  const after =
    direction === "add" ? remainingMicros + micros : remainingMicros - micros;
  const values = {
    amount: creditsLabel(t, format, micros),
    who,
    from: format.credits(remainingMicros),
    to: format.credits(after),
  };
  if (direction === "add") {
    return t("effectAdd", values);
  }
  if (after < 0) {
    return t("effectRemoveBelow", values);
  }
  return after === 0 ? t("effectRemoveAt", values) : t("effectRemove", values);
}

/** The adjust button: "Add 250 credits", or "Add credits" before a number. */
function submitLabel(
  t: CreditsT,
  direction: "add" | "remove",
  amount: string | null,
): string {
  if (amount === null) {
    return t(direction === "add" ? "submitAddAny" : "submitRemoveAny");
  }
  return t(direction === "add" ? "submitAdd" : "submitRemove", { amount });
}

type Grant = AdminUserCredits["grants"][number];

/** The fixed line of a grant no admin made; null for an admin's change. */
const SYSTEM_GRANT_LABEL = {
  signup: "signupGrant",
  subscription: "planGrant",
  subscription_topup: "planTopUp",
  subscription_expiry: "planExpiry",
  credit_pack: "packGrant",
  credit_pack_refund: "packRefund",
  referral: "referralGrant",
  referral_refund: "referralRefund",
  gift: "giftGrant",
  admin: null,
} as const satisfies Record<Grant["kind"], string | null>;

function grantLook(grant: Grant) {
  if (grant.kind === "signup" || grant.kind === "gift") {
    return {
      Icon: GiftIcon,
      tone: "bg-primary-soft text-primary-soft-foreground",
    };
  }
  if (
    grant.kind === "subscription" ||
    grant.kind === "subscription_topup" ||
    grant.kind === "credit_pack"
  ) {
    return {
      Icon: CreditCardIcon,
      tone: "bg-primary-soft text-primary-soft-foreground",
    };
  }
  if (grant.kind === "credit_pack_refund") {
    return {
      Icon: MinusIcon,
      tone: "bg-danger-soft text-danger-soft-foreground",
    };
  }
  if (grant.kind === "subscription_expiry") {
    return { Icon: HourglassIcon, tone: "bg-default text-muted-foreground" };
  }
  return grant.amountMicros < 0
    ? { Icon: MinusIcon, tone: "bg-danger-soft text-danger-soft-foreground" }
    : { Icon: PlusIcon, tone: "bg-success-soft text-success-soft-foreground" };
}

function GrantRow({ grant, now }: { grant: Grant; now: Date | number }) {
  const t = useTranslations("admin.userCredits");
  const format = useAdminFormat();
  const { Icon, tone } = grantLook(grant);
  const systemLabel = SYSTEM_GRANT_LABEL[grant.kind];
  return (
    <li className="flex items-start gap-3 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0">
      <span
        aria-hidden
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          tone,
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* The amount shares the first line, so the reason below gets the
            full width on a phone. */}
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-pretty text-muted-foreground text-sm [overflow-wrap:anywhere]">
            {systemLabel ? (
              <span className="font-medium text-foreground">
                {t(systemLabel)}
              </span>
            ) : (
              t.rich(grant.amountMicros < 0 ? "removedBy" : "addedBy", {
                email: grant.createdByEmail ?? t("deletedAdmin"),
                strong: (chunks) => (
                  <span className="font-medium text-foreground">{chunks}</span>
                ),
              })
            )}
          </p>
          <span
            className={cn(
              "shrink-0 whitespace-nowrap font-medium text-sm tabular-nums",
              grant.amountMicros < 0
                ? "text-danger-soft-foreground"
                : "text-foreground",
            )}
          >
            {signed(format, grant.amountMicros)}
            <span className="sr-only"> {t("unit")}</span>
          </span>
        </div>
        {grant.note ? (
          <p className="whitespace-pre-line text-pretty text-foreground text-sm [overflow-wrap:anywhere]">
            {grant.note}
          </p>
        ) : null}
        <time
          dateTime={new Date(grant.createdAt).toISOString()}
          title={format.dateTime(grant.createdAt)}
          className="text-muted-foreground text-xs"
        >
          {format.relative(grant.createdAt, now)}
        </time>
      </div>
    </li>
  );
}

const AMOUNT_PATTERN = /^\d{1,7}$/;
const REASON_MAX = 500;

/** Whole credits from 1 to the bound ("1,000" allowed), else null. */
function parseAmount(text: string): number | null {
  const typed = toAsciiDigits(text).trim().replaceAll(",", "");
  if (!AMOUNT_PATTERN.test(typed)) {
    return null;
  }
  const value = Number(typed);
  return value > 0 && value <= MAX_CREDIT_ADJUSTMENT_CREDITS ? value : null;
}

function AdjustDialog({
  open,
  onOpenChange,
  who,
  email,
  remainingMicros,
  onAdjust,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  who: string;
  email: string;
  remainingMicros: number;
  onAdjust: (credits: number, reason: string) => Promise<string | null>;
}) {
  const t = useTranslations("admin.userCredits");
  const tCommon = useTranslations("common");
  const format = useAdminFormat();
  const id = useId();
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDirection("add");
      setAmount("");
      setReason("");
      setError(null);
    }
  }
  const credits = parseAmount(amount);
  const delta = credits === null ? null : credits * MICRO_CREDITS_PER_CREDIT;
  const amountText = delta === null ? null : creditsLabel(t, format, delta);
  const effect =
    delta === null
      ? null
      : adjustEffect(t, format, direction, delta, who, remainingMicros);
  const amountInvalid = error !== null && credits === null ? true : undefined;
  const reasonInvalid =
    error !== null && credits !== null && reason.trim() === ""
      ? true
      : undefined;

  function close(next: boolean) {
    if (!pending) {
      onOpenChange(next);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (credits === null) {
      setError(
        t("invalidAmount", {
          max: format.count(MAX_CREDIT_ADJUSTMENT_CREDITS),
        }),
      );
      return;
    }
    if (reason.trim() === "") {
      setError(t("reasonMissing"));
      return;
    }
    setPending(true);
    setError(null);
    const failure = await onAdjust(
      direction === "add" ? credits : -credits,
      reason.trim(),
    );
    setPending(false);
    if (failure) {
      setError(failure);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogIcon>
              <CoinsIcon />
            </DialogIcon>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {t("adjustTitle", { who })}
            </DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {t("adjustDescription", {
                email,
                amount: format.credits(remainingMicros),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-5">
            <ToggleGroup
              aria-label={t("direction")}
              value={[direction]}
              onValueChange={(values: unknown[]) => {
                if (values.includes("remove")) {
                  setDirection("remove");
                } else if (values.includes("add")) {
                  setDirection("add");
                }
              }}
              spacing={1}
              variant="outline"
              className="w-full *:grow"
            >
              <ToggleGroupItem value="add">
                <PlusIcon aria-hidden />
                {t("add")}
              </ToggleGroupItem>
              <ToggleGroupItem value="remove">
                <MinusIcon aria-hidden />
                {t("remove")}
              </ToggleGroupItem>
            </ToggleGroup>
            <Field data-invalid={amountInvalid}>
              <FieldLabel htmlFor={`${id}-amount`}>
                {t("amountLabel")}
              </FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id={`${id}-amount`}
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  placeholder={format.count(100)}
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setError(null);
                  }}
                  aria-invalid={amountInvalid}
                  className="tabular-nums"
                />
                <InputGroupAddon align="inline-end">
                  {t("unit")}
                </InputGroupAddon>
              </InputGroup>
              <FieldDescription>
                {t("amountHint", {
                  max: format.count(MAX_CREDIT_ADJUSTMENT_CREDITS),
                  cent: format.cost(NANO_USD_PER_CREDIT),
                })}
              </FieldDescription>
            </Field>
            <Field data-invalid={reasonInvalid}>
              <FieldLabel htmlFor={`${id}-reason`}>
                {t("reasonLabel")}
              </FieldLabel>
              <Textarea
                id={`${id}-reason`}
                required
                maxLength={REASON_MAX}
                rows={3}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
                placeholder={t("reasonPlaceholder")}
                aria-invalid={reasonInvalid}
              />
              <FieldDescription>
                {t.rich("reasonHint", {
                  length: reason.length,
                  max: REASON_MAX,
                  count: (chunks) => (
                    <span className="tabular-nums">{chunks}</span>
                  ),
                })}
              </FieldDescription>
            </Field>
            <p
              aria-live="polite"
              className="min-h-10 text-pretty text-foreground text-sm"
              data-testid="admin-credit-effect"
            >
              {effect}
            </p>
            {error ? <FieldError>{error}</FieldError> : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              disabled={pending}
              onClick={() => close(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button
              type="submit"
              variant={direction === "remove" ? "destructive" : "default"}
              disabled={pending}
            >
              {pending ? <Spinner /> : null}
              {submitLabel(t, direction, amountText)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

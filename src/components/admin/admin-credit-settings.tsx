"use client";

import { GiftIcon, PercentIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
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
import { toast } from "@/components/ui/toast";
import { setCreditMarkup, setSignupCredits } from "@/lib/admin/actions";
import {
  DEFAULT_CREDIT_MARKUP_BPS,
  DEFAULT_SIGNUP_CREDIT_MICROS,
  MAX_CREDIT_MARKUP_BPS,
  MAX_SIGNUP_CREDITS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import type { ActionResult } from "@/lib/auth/action";
import { chargeMicros } from "@/lib/credits/math";
import { toAsciiDigits } from "./admin-format";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * The two credit settings: the markup on provider cost and the credits
 * every account gets once. Each shows the value in force, whether it is
 * the default, and a figure to sanity-check it with. Changing one opens a
 * dialog whose last sentence always says exactly what saving does (typing
 * a value or choosing "Use the default" rewrites it), then the password if
 * the server wants it; the page refreshes once the server agreed.
 */

const NANO_USD_PER_USD = 1_000_000_000;
/** Nano-dollars per micro-credit (1 credit = $0.01). */
const NANO_USD_PER_MICRO_CREDIT = 10;

export interface AdminCreditSettingsHandlers {
  setCreditMarkup: typeof setCreditMarkup;
  setSignupCredits: typeof setSignupCredits;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminCreditSettingsHandlers = {
  setCreditMarkup,
  setSignupCredits,
};

/** Credits charged for $1.00 of provider cost at `bps`. */
function perDollar(format: AdminFormat, bps: number): string {
  return format.credits(chargeMicros(NANO_USD_PER_USD, bps));
}

/** What `micros` of credits buys in provider cost at `bps` (rounded down). */
function providerCostOf(
  format: AdminFormat,
  micros: number,
  bps: number,
): string {
  const nano = Math.floor(
    (micros * NANO_USD_PER_MICRO_CREDIT * 10_000) / (10_000 + bps),
  );
  return format.cost(nano);
}

function wholeCredits(format: AdminFormat, micros: number): string {
  return format.count(micros / MICRO_CREDITS_PER_CREDIT);
}

/** `$1.00`, for "a call that costs $1.00". */
function oneDollar(format: AdminFormat): string {
  return format.cost(NANO_USD_PER_USD);
}

/** `yes` when the value shown is the default (`{isDefault, select, ...}`). */
function defaultFlag(isDefault: boolean): "yes" | "no" {
  return isDefault ? "yes" : "no";
}

type Setting = "markup" | "signup";

export function AdminCreditSettings({
  markupBps,
  markupBpsSetting,
  signupCreditMicros,
  signupCreditMicrosSetting,
  adminEmail,
  handlers = SERVER_ACTIONS,
}: {
  /** In force (the admin's value or the default). */
  markupBps: number;
  /** What an admin set; null: the default. */
  markupBpsSetting: number | null;
  signupCreditMicros: number;
  signupCreditMicrosSetting: number | null;
  adminEmail?: string;
  handlers?: AdminCreditSettingsHandlers;
}) {
  const t = useTranslations("admin.credits");
  const tErrors = useTranslations("errors");
  const format = useAdminFormat();
  const router = useRouter();
  const [open, setOpen] = useState<Setting | null>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Sends an action; on success toasts, closes and refreshes. */
  async function perform<T>(
    action: () => Promise<ActionResult<T>>,
    describe: (data: T) => { title: string; description?: string },
  ): Promise<string | null> {
    try {
      const result = await runSudo(action);
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      toast.add({ ...describe(result.data), type: "success" });
      setOpen(null);
      router.refresh();
      return null;
    } catch {
      return tErrors("generic");
    }
  }

  const rows: {
    name: Setting;
    title: string;
    icon: typeof PercentIcon;
    custom: boolean;
    value: string;
    detail: string;
  }[] = [
    {
      name: "markup",
      title: t("markup.title"),
      icon: PercentIcon,
      custom: markupBpsSetting !== null,
      value: format.markup(markupBps),
      detail: t("markup.detail", {
        dollar: oneDollar(format),
        credits: perDollar(format, markupBps),
      }),
    },
    {
      name: "signup",
      title: t("signup.title"),
      icon: GiftIcon,
      custom: signupCreditMicrosSetting !== null,
      value: t("signup.value", {
        amount: wholeCredits(format, signupCreditMicros),
      }),
      detail: t("signup.detail", {
        cost: providerCostOf(format, signupCreditMicros, markupBps),
      }),
    },
  ];

  return (
    <>
      <ul className="flex flex-col overflow-hidden rounded-3xl bg-surface shadow-surface">
        {rows.map((row) => {
          const Icon = row.icon;
          return (
            <li
              key={row.name}
              className="flex items-start gap-4 border-separator border-b p-4 last:border-b-0 sm:items-center sm:p-5"
              data-testid={`admin-credit-${row.name}`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-default text-foreground">
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    id={`credit-${row.name}`}
                    className="font-medium text-foreground text-sm"
                  >
                    {row.title}
                  </span>
                  <Badge
                    variant={row.custom ? "soft" : "secondary"}
                    color={row.custom ? "accent" : "default"}
                    size="sm"
                  >
                    {row.custom ? t("custom") : t("default")}
                  </Badge>
                </span>
                <span className="font-semibold text-foreground text-lg tabular-nums [overflow-wrap:anywhere]">
                  {row.value}
                </span>
                <span className="text-pretty text-muted-foreground text-sm">
                  {row.detail}
                </span>
              </div>
              <Button
                variant="tertiary"
                size="sm"
                aria-describedby={`credit-${row.name}`}
                onClick={() => setOpen(row.name)}
                className="shrink-0"
              >
                {t("change")}
              </Button>
            </li>
          );
        })}
      </ul>
      <MarkupDialog
        open={open === "markup"}
        onOpenChange={(next) => setOpen(next ? "markup" : null)}
        bps={markupBps}
        custom={markupBpsSetting !== null}
        onSave={(percent) =>
          perform(
            () => handlers.setCreditMarkup({ markupPercent: percent }),
            (data) => ({
              title: t(data.bps === null ? "markup.reset" : "markup.set", {
                markup: format.markup(data.inForceBps),
              }),
              description: t("markup.toast", {
                credits: perDollar(format, data.inForceBps),
                dollar: oneDollar(format),
              }),
            }),
          )
        }
      />
      <SignupDialog
        open={open === "signup"}
        onOpenChange={(next) => setOpen(next ? "signup" : null)}
        micros={signupCreditMicros}
        markupBps={markupBps}
        custom={signupCreditMicrosSetting !== null}
        onSave={(credits) =>
          perform(
            () => handlers.setSignupCredits({ credits }),
            (data) => ({
              title: t(data.micros === null ? "signup.reset" : "signup.set", {
                amount: wholeCredits(format, data.inForceMicros),
              }),
              description: t("signup.toast"),
            }),
          )
        }
      />
      {dialog}
    </>
  );
}

/**
 * The shared shape of both dialogs: one field, a sentence that says what
 * saving does, "Use the default" when a custom value is set.
 */
function SettingDialog({
  open,
  onOpenChange,
  icon,
  title,
  now,
  label,
  addon,
  value,
  onValue,
  placeholder,
  hint,
  effect,
  error,
  pending,
  showDefault,
  onDefault,
  onSubmit,
  confirmLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: React.ReactNode;
  title: string;
  now: string;
  label: string;
  addon: { text: string; align: "inline-start" | "inline-end" };
  value: string;
  onValue: (value: string) => void;
  placeholder: string;
  hint: string;
  /** What saving does, in words; null while the value is not valid. */
  effect: string | null;
  error: string | null;
  pending: boolean;
  showDefault: boolean;
  onDefault: () => void;
  onSubmit: () => void;
  confirmLabel: string;
}) {
  const t = useTranslations("admin.credits");
  const tCommon = useTranslations("common");
  const id = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[440px]">
        <form
          className="contents"
          noValidate
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogIcon>{icon}</DialogIcon>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t("now", { now })}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-value`}>{label}</FieldLabel>
              <InputGroup>
                {addon.align === "inline-start" ? (
                  <InputGroupAddon>{addon.text}</InputGroupAddon>
                ) : null}
                <InputGroupInput
                  id={`${id}-value`}
                  inputMode="decimal"
                  autoComplete="off"
                  autoFocus
                  placeholder={placeholder}
                  value={value}
                  onChange={(event) => onValue(event.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={`${id}-effect`}
                  className="tabular-nums"
                />
                {addon.align === "inline-end" ? (
                  <InputGroupAddon align="inline-end">
                    {addon.text}
                  </InputGroupAddon>
                ) : null}
              </InputGroup>
              <FieldDescription>{hint}</FieldDescription>
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            <p
              id={`${id}-effect`}
              aria-live="polite"
              className="min-h-10 text-pretty text-foreground text-sm"
              data-testid="admin-credit-effect"
            >
              {effect}
            </p>
          </DialogBody>
          <DialogFooter className="justify-between">
            {showDefault ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={onDefault}
                className="me-auto"
              >
                {t("useDefault")}
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <Button
                type="button"
                variant="tertiary"
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                {tCommon("actions.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                {confirmLabel}
              </Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's own state: the text typed, "restore the default", errors. */
function useSettingForm(open: boolean, initial: string) {
  const [value, setValue] = useState(initial);
  const [restoring, setRestoring] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Start from the value in force each time it opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(initial);
      setRestoring(false);
      setError(null);
    }
  }
  return {
    value,
    restoring,
    pending,
    error,
    setError,
    type(next: string) {
      setValue(next);
      setRestoring(false);
      setError(null);
    },
    restore(defaultText: string) {
      setValue(defaultText);
      setRestoring(true);
      setError(null);
    },
    async save(run: () => Promise<string | null>) {
      setPending(true);
      setError(null);
      const failure = await run();
      setPending(false);
      if (failure) {
        setError(failure);
      }
    },
  };
}

const PERCENT_PATTERN = /^\d{1,4}(\.\d{1,2})?$/;
const MAX_PERCENT = MAX_CREDIT_MARKUP_BPS / 100;

function MarkupDialog({
  open,
  onOpenChange,
  bps,
  custom,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bps: number;
  custom: boolean;
  onSave: (percent: number | null) => Promise<string | null>;
}) {
  const t = useTranslations("admin.credits");
  const format = useAdminFormat();
  const form = useSettingForm(open, String(bps / 100));
  const typed = toAsciiDigits(form.value).trim().replace(/%$/, "").trim();
  const valid = PERCENT_PATTERN.test(typed) && Number(typed) <= MAX_PERCENT;
  let nextBps: number | null = null;
  if (form.restoring) {
    nextBps = DEFAULT_CREDIT_MARKUP_BPS;
  } else if (valid) {
    nextBps = Math.round(Number(typed) * 100);
  }
  const effect =
    nextBps === null
      ? null
      : t("markup.effect", {
          markup: format.markup(nextBps),
          isDefault: defaultFlag(form.restoring),
          dollar: oneDollar(format),
          credits: perDollar(format, nextBps),
        });
  return (
    <SettingDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<PercentIcon />}
      title={t("markup.title")}
      now={t("markup.now", {
        markup: format.markup(bps),
        isDefault: defaultFlag(!custom),
        credits: perDollar(format, bps),
        dollar: oneDollar(format),
      })}
      label={t("markup.label")}
      addon={{ text: "%", align: "inline-end" }}
      value={form.value}
      onValue={form.type}
      placeholder={String(DEFAULT_CREDIT_MARKUP_BPS / 100)}
      hint={t("markup.hint", {
        max: format.markup(MAX_CREDIT_MARKUP_BPS),
        cent: format.cost(NANO_USD_PER_MICRO_CREDIT * MICRO_CREDITS_PER_CREDIT),
      })}
      effect={effect}
      error={form.error}
      pending={form.pending}
      showDefault={custom}
      onDefault={() => form.restore(String(DEFAULT_CREDIT_MARKUP_BPS / 100))}
      confirmLabel={form.restoring ? t("useDefault") : t("markup.save")}
      onSubmit={() => {
        if (nextBps === null) {
          form.setError(
            t("markup.invalid", { max: format.count(MAX_PERCENT) }),
          );
          return;
        }
        form
          .save(() => onSave(form.restoring ? null : nextBps / 100))
          .catch(() => undefined);
      }}
    />
  );
}

const CREDITS_PATTERN = /^\d{1,7}$/;

function SignupDialog({
  open,
  onOpenChange,
  micros,
  markupBps,
  custom,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  micros: number;
  markupBps: number;
  custom: boolean;
  onSave: (credits: number | null) => Promise<string | null>;
}) {
  const t = useTranslations("admin.credits");
  const tCommon = useTranslations("common");
  const format = useAdminFormat();
  const form = useSettingForm(
    open,
    String(Math.round(micros / MICRO_CREDITS_PER_CREDIT)),
  );
  const typed = toAsciiDigits(form.value).trim().replaceAll(",", "");
  const valid =
    CREDITS_PATTERN.test(typed) && Number(typed) <= MAX_SIGNUP_CREDITS;
  let nextMicros: number | null = null;
  if (form.restoring) {
    nextMicros = DEFAULT_SIGNUP_CREDIT_MICROS;
  } else if (valid) {
    nextMicros = Number(typed) * MICRO_CREDITS_PER_CREDIT;
  }
  let effect: string | null = null;
  if (nextMicros !== null) {
    effect =
      nextMicros === 0
        ? t("signup.effectNone")
        : t("signup.effect", {
            amount: wholeCredits(format, nextMicros),
            count: nextMicros / MICRO_CREDITS_PER_CREDIT,
            isDefault: defaultFlag(form.restoring),
            cost: providerCostOf(format, nextMicros, markupBps),
          });
  }
  return (
    <SettingDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<GiftIcon />}
      title={t("signup.title")}
      now={t("signup.now", {
        amount: wholeCredits(format, micros),
        isDefault: defaultFlag(!custom),
      })}
      label={t("signup.label")}
      addon={{ text: t("signup.addon"), align: "inline-end" }}
      value={form.value}
      onValue={form.type}
      placeholder={wholeCredits(format, DEFAULT_SIGNUP_CREDIT_MICROS)}
      hint={t("signup.hint", { max: format.count(MAX_SIGNUP_CREDITS) })}
      effect={effect}
      error={form.error}
      pending={form.pending}
      showDefault={custom}
      onDefault={() =>
        form.restore(
          String(DEFAULT_SIGNUP_CREDIT_MICROS / MICRO_CREDITS_PER_CREDIT),
        )
      }
      confirmLabel={form.restoring ? t("useDefault") : tCommon("actions.save")}
      onSubmit={() => {
        if (nextMicros === null) {
          form.setError(
            t("signup.invalid", { max: format.count(MAX_SIGNUP_CREDITS) }),
          );
          return;
        }
        form
          .save(() =>
            onSave(
              form.restoring ? null : nextMicros / MICRO_CREDITS_PER_CREDIT,
            ),
          )
          .catch(() => undefined);
      }}
    />
  );
}

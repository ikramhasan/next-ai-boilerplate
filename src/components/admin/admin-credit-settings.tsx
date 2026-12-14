"use client";

import { GiftIcon, PercentIcon } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { formatCost } from "@/lib/ai/pricing/format";
import type { ActionResult } from "@/lib/auth/action";
import { formatCredits } from "@/lib/credits/format";
import { chargeMicros } from "@/lib/credits/math";
import { formatMarkup } from "./admin-format";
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
function perDollar(bps: number): string {
  return formatCredits(chargeMicros(NANO_USD_PER_USD, bps));
}

/** What `micros` of credits buys in provider cost at `bps` (rounded down). */
function providerCostOf(micros: number, bps: number): string {
  const nano = Math.floor(
    (micros * NANO_USD_PER_MICRO_CREDIT * 10_000) / (10_000 + bps),
  );
  return formatCost(nano);
}

function wholeCredits(micros: number): string {
  return (micros / MICRO_CREDITS_PER_CREDIT).toLocaleString("en-US", {
    maximumFractionDigits: 0,
  });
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
      return "Something went wrong. Try again.";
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
      title: "Markup on cost",
      icon: PercentIcon,
      custom: markupBpsSetting !== null,
      value: formatMarkup(markupBps),
      detail: `A call that costs $1.00 is charged ${perDollar(markupBps)} credits. Set when a call starts, so a change applies to new calls only.`,
    },
    {
      name: "signup",
      title: "Sign-up credits",
      icon: GiftIcon,
      custom: signupCreditMicrosSetting !== null,
      value: `${wholeCredits(signupCreditMicros)} credits`,
      detail: `Given once per account. At the current markup they pay for ${providerCostOf(signupCreditMicros, markupBps)} of model cost.`,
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
                    {row.custom ? "Custom" : "Default"}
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
                Change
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
              title:
                data.bps === null
                  ? `Markup back to the default, ${formatMarkup(data.inForceBps)}`
                  : `Markup set to ${formatMarkup(data.inForceBps)}`,
              description: `New calls are charged ${perDollar(data.inForceBps)} credits per $1.00 of cost.`,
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
              title:
                data.micros === null
                  ? `Sign-up credits back to the default, ${wholeCredits(data.inForceMicros)}`
                  : `Sign-up credits set to ${wholeCredits(data.inForceMicros)}`,
              description: "Accounts that already got theirs keep them.",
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
            <DialogDescription>Now: {now}.</DialogDescription>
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
                Use the default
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
                Cancel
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
  const form = useSettingForm(open, String(bps / 100));
  const typed = form.value.trim().replace(/%$/, "").trim();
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
      : `New model calls are charged at cost plus ${formatMarkup(nextBps)}${form.restoring ? " (the default)" : ""}: a call that costs $1.00 is charged ${perDollar(nextBps)} credits. Calls already made keep their price.`;
  return (
    <SettingDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<PercentIcon />}
      title="Markup on cost"
      now={`${formatMarkup(bps)}${custom ? "" : " (the default)"}, ${perDollar(bps)} credits per $1.00 of cost`}
      label="Percent on top of what the provider charges"
      addon={{ text: "%", align: "inline-end" }}
      value={form.value}
      onValue={form.type}
      placeholder={String(DEFAULT_CREDIT_MARKUP_BPS / 100)}
      hint={`0 charges cost alone; at most ${formatMarkup(MAX_CREDIT_MARKUP_BPS)}. 1 credit is $0.01.`}
      effect={effect}
      error={form.error}
      pending={form.pending}
      showDefault={custom}
      onDefault={() => form.restore(String(DEFAULT_CREDIT_MARKUP_BPS / 100))}
      confirmLabel={form.restoring ? "Use the default" : "Save markup"}
      onSubmit={() => {
        if (nextBps === null) {
          form.setError(
            `Enter a percentage from 0 to ${MAX_PERCENT.toLocaleString("en-US")}, like 75 or 12.5.`,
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
  const form = useSettingForm(
    open,
    String(Math.round(micros / MICRO_CREDITS_PER_CREDIT)),
  );
  const typed = form.value.trim().replaceAll(",", "");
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
    const amount = `${wholeCredits(nextMicros)} ${nextMicros === MICRO_CREDITS_PER_CREDIT ? "credit" : "credits"}`;
    effect =
      nextMicros === 0
        ? "Accounts created from now on get no credits: they cannot chat until an admin adds some. Accounts that already got theirs keep them."
        : `Accounts created from now on get ${amount}${form.restoring ? " (the default)" : ""}, worth ${providerCostOf(nextMicros, markupBps)} of model cost at the current markup. Accounts that already got theirs keep them.`;
  }
  return (
    <SettingDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<GiftIcon />}
      title="Sign-up credits"
      now={`${wholeCredits(micros)} credits${custom ? "" : " (the default)"}`}
      label="Credits each new account gets"
      addon={{ text: "credits", align: "inline-end" }}
      value={form.value}
      onValue={form.type}
      placeholder={wholeCredits(DEFAULT_SIGNUP_CREDIT_MICROS)}
      hint={`Whole credits, 0 to ${MAX_SIGNUP_CREDITS.toLocaleString("en-US")}. An older account that has not used the chat since credits were added gets this amount too, on its first visit.`}
      effect={effect}
      error={form.error}
      pending={form.pending}
      showDefault={custom}
      onDefault={() =>
        form.restore(
          String(DEFAULT_SIGNUP_CREDIT_MICROS / MICRO_CREDITS_PER_CREDIT),
        )
      }
      confirmLabel={form.restoring ? "Use the default" : "Save"}
      onSubmit={() => {
        if (nextMicros === null) {
          form.setError(
            `Enter whole credits from 0 to ${MAX_SIGNUP_CREDITS.toLocaleString("en-US")}.`,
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

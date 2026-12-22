"use client";

import { GiftIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { setReferralTerms } from "@/lib/admin/actions";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  DEFAULT_REFERRAL_TERMS,
  MAX_REFERRAL_CREDITS,
  MAX_REFERRAL_HOLD_DAYS,
  MAX_REFERRAL_MONTHLY_CAP,
  type ReferralTerms,
  type ReferralTermsSetting,
} from "@/lib/referrals/limits";
import { toAsciiDigits } from "./admin-format";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * What a referral is worth, on the settings page: the four terms in force
 * and one dialog to change them. An empty field is the default (shown as
 * its placeholder).
 */

const FIELDS = ["referrer", "invitee", "hold", "cap"] as const;
type FieldName = (typeof FIELDS)[number];

const MAX: Record<FieldName, number> = {
  referrer: MAX_REFERRAL_CREDITS,
  invitee: MAX_REFERRAL_CREDITS,
  hold: MAX_REFERRAL_HOLD_DAYS,
  cap: MAX_REFERRAL_MONTHLY_CAP,
};

const credits = (micros: number) => micros / MICRO_CREDITS_PER_CREDIT;

/** The terms as the numbers an admin types. */
function numbersOf(terms: ReferralTermsSetting) {
  const whole = (micros: number | null) =>
    micros === null ? null : credits(micros);
  return {
    referrer: whole(terms.referrerRewardMicros),
    invitee: whole(terms.inviteeRewardMicros),
    hold: terms.holdDays,
    cap: terms.monthlyCap,
  } satisfies Record<FieldName, number | null>;
}

const DEFAULTS = numbersOf(DEFAULT_REFERRAL_TERMS);

export interface AdminReferralTermsHandlers {
  setReferralTerms: typeof setReferralTerms;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminReferralTermsHandlers = { setReferralTerms };

export function AdminReferralTerms({
  terms,
  setting,
  adminEmail,
  handlers = SERVER_ACTIONS,
}: {
  /** In force. */
  terms: ReferralTerms;
  /** What an admin set; null fields are the default. */
  setting: ReferralTermsSetting;
  adminEmail?: string;
  handlers?: AdminReferralTermsHandlers;
}) {
  const t = useTranslations("admin.referralTerms");
  const format = useAdminFormat();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });
  const rows: [FieldName, string][] = [
    [
      "referrer",
      t("credits", { amount: format.credits(terms.referrerRewardMicros) }),
    ],
    [
      "invitee",
      t("credits", { amount: format.credits(terms.inviteeRewardMicros) }),
    ],
    ["hold", t("days", { count: terms.holdDays })],
    ["cap", t("perMonth", { count: terms.monthlyCap })],
  ];
  return (
    <>
      <div className="flex flex-col gap-4 rounded-3xl bg-surface p-4 shadow-surface sm:p-5">
        <dl className="flex flex-col gap-2 text-sm">
          {rows.map(([name, value]) => (
            <div key={name} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{t(name)}</dt>
              <dd className="text-end tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => setOpen(true)}
        >
          {t("edit")}
        </Button>
      </div>
      <TermsDialog
        open={open}
        onOpenChange={setOpen}
        initial={numbersOf(setting)}
        onSave={async (next) => {
          const result = await runSudo(() =>
            handlers.setReferralTerms({
              referrerCredits: next.referrer,
              inviteeCredits: next.invitee,
              holdDays: next.hold,
              monthlyCap: next.cap,
            }),
          );
          if (result.ok) {
            toast.add({ title: t("done"), type: "success" });
            setOpen(false);
            router.refresh();
            return null;
          }
          return "cancelled" in result ? null : result.error;
        }}
      />
      {dialog}
    </>
  );
}

type Numbers = Record<FieldName, number | null>;

const textOf = (numbers: Numbers) =>
  Object.fromEntries(
    FIELDS.map((name) => [name, numbers[name]?.toString() ?? ""]),
  ) as Record<FieldName, string>;

function TermsDialog({
  open,
  onOpenChange,
  initial,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: Numbers;
  onSave: (next: Numbers) => Promise<string | null>;
}) {
  const t = useTranslations("admin.referralTerms");
  const tErrors = useTranslations("admin.errors");
  const tGeneric = useTranslations("errors");
  const tCommon = useTranslations("common");
  const id = useId();
  const [values, setValues] = useState(textOf(initial));
  const [error, setError] = useState<{
    field: FieldName | null;
    message: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // Start from what is set each time it opens.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValues(textOf(initial));
      setError(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: Numbers = { ...initial };
    for (const name of FIELDS) {
      const typed = toAsciiDigits(values[name]).trim().replaceAll(",", "");
      if (
        typed !== "" &&
        !(/^\d{1,7}$/.test(typed) && Number(typed) <= MAX[name])
      ) {
        setError({ field: name, message: tErrors("referralTerms") });
        return;
      }
      next[name] = typed === "" ? null : Number(typed);
    }
    setPending(true);
    setError(null);
    const failed = await onSave(next).catch(() => tGeneric("generic"));
    setError(failed ? { field: null, message: failed } : null);
    setPending(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <form className="contents" noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogIcon>
              <GiftIcon />
            </DialogIcon>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {FIELDS.map((name) => {
              const failed = error?.field === name;
              return (
                <Field key={name} data-invalid={failed || undefined}>
                  <FieldLabel htmlFor={`${id}-${name}`}>
                    {t(`fields.${name}`)}
                  </FieldLabel>
                  <Input
                    id={`${id}-${name}`}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={String(DEFAULTS[name])}
                    value={values[name]}
                    aria-invalid={failed || undefined}
                    onChange={(event) => {
                      setValues((current) => ({
                        ...current,
                        [name]: event.target.value,
                      }));
                      setError(null);
                    }}
                  />
                  {failed ? <FieldError>{error.message}</FieldError> : null}
                </Field>
              );
            })}
            <p className="text-pretty">{t("effect")}</p>
            {error && !error.field ? (
              <FieldError>{error.message}</FieldError>
            ) : null}
          </DialogBody>
          <DialogFooter>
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
              {tCommon("actions.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

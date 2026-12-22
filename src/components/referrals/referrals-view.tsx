"use client";

import { cn } from "cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { formatCredits } from "@/lib/credits/format";
import type { ReferralListItem } from "@/lib/referrals/types";
import { ReferralOffer } from "./referral-offer";

/*
 * `/referrals`: what an invitation is worth, the user's link and code, a
 * field to invite by email, and everyone they invited with where each one
 * is. Presentational; the page wires it to the server actions.
 */

export type ReferralResult = { ok: true } | { ok: false; error: string };

/** A list row, its date already in the viewer's language and time zone. */
export type ReferralRowView = ReferralListItem & { dueLabel: string | null };

export function ReferralsFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("referrals");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <h1 className="text-balance font-semibold text-2xl tracking-tight">
          {t("title")}
        </h1>
        {children}
      </div>
    </div>
  );
}

export interface ReferralsViewProps {
  /** Null while referrals are off: only the list is left. */
  invite: {
    url: string;
    code: string;
    referrerRewardMicros: number;
    inviteeRewardMicros: number;
  } | null;
  people: readonly ReferralRowView[];
  /** The user may still enter someone's code. */
  canClaim: boolean;
  onInvite: (email: string) => Promise<ReferralResult>;
  onClaim: (code: string) => Promise<ReferralResult>;
}

export function ReferralsView({
  invite,
  people,
  canClaim,
  onInvite,
  onClaim,
}: ReferralsViewProps) {
  const t = useTranslations("referrals");
  return (
    <>
      {invite ? (
        <>
          <p className="-mt-4 text-pretty text-muted-foreground text-sm">
            <ReferralOffer {...invite} />
          </p>
          <section className="flex flex-col gap-4 rounded-3xl bg-surface p-4 shadow-surface sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row">
              <CopyField
                id="referral-link"
                label={t("link")}
                copyLabel={t("copyLink")}
                value={invite.url}
                shown={invite.url.replace(/^https?:\/\//, "")}
                className="min-w-0 flex-1"
              />
              <CopyField
                id="referral-code"
                label={t("code")}
                copyLabel={t("copyCode")}
                value={invite.code}
                shown={invite.code}
                className="sm:w-44"
              />
            </div>
            <InlineForm
              id="referral-email"
              type="email"
              label={t("email")}
              placeholder={t("emailPlaceholder")}
              submitLabel={t("send")}
              onSubmit={onInvite}
            />
          </section>
        </>
      ) : null}
      {people.length > 0 ? <People people={people} /> : null}
      {invite && canClaim ? <Claim onClaim={onClaim} /> : null}
    </>
  );
}

function CopyField({
  id,
  label,
  copyLabel,
  value,
  shown,
  className,
}: {
  id: string;
  label: string;
  copyLabel: string;
  value: string;
  shown: string;
  className?: string;
}) {
  const t = useTranslations("referrals");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          readOnly
          value={shown}
          className="min-w-0 flex-1 truncate"
          // Selected, it can be copied by hand where the button cannot.
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon"
          variant="secondary"
          aria-label={copied ? t("copied") : copyLabel}
          onClick={() => {
            const written = navigator.clipboard?.writeText(value);
            written?.then(
              () => setCopied(true),
              () => document.getElementById(id)?.focus(),
            );
            if (!written) {
              document.getElementById(id)?.focus();
            }
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
        <span role="status" className="sr-only">
          {copied ? t("copied") : ""}
        </span>
      </div>
    </Field>
  );
}

/** One field and its button; it empties once the server agreed. */
function InlineForm({
  id,
  type,
  label,
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
}: {
  id: string;
  type: "email" | "text";
  label: string;
  placeholder?: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (value: string) => Promise<ReferralResult>;
}) {
  const generic = useTranslations("errors")("generic");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await onSubmit(value.trim()).catch(() => ({
      ok: false as const,
      error: generic,
    }));
    setPending(false);
    if (result.ok) {
      setValue("");
    } else {
      setError(result.error);
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type={type}
            inputMode={type}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={autoFocus}
            maxLength={254}
            placeholder={placeholder}
            value={value}
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            className="min-w-0 flex-1"
          />
          <Button type="submit" disabled={pending || value.trim() === ""}>
            {pending ? <Spinner /> : null}
            {submitLabel}
          </Button>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
    </form>
  );
}

function Claim({ onClaim }: { onClaim: ReferralsViewProps["onClaim"] }) {
  const t = useTranslations("referrals.claim");
  const [open, setOpen] = useState(false);
  return open ? (
    <InlineForm
      id="referral-claim"
      type="text"
      label={t("label")}
      submitLabel={t("submit")}
      autoFocus
      onSubmit={onClaim}
    />
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      // Its text lines up with the page's.
      className="-ms-3 self-start"
      onClick={() => setOpen(true)}
    >
      {t("open")}
    </Button>
  );
}

function People({ people }: { people: readonly ReferralRowView[] }) {
  const t = useTranslations("referrals");
  return (
    <ul aria-label={t("listLabel")} className="flex flex-col">
      {people.map((person) => (
        <li
          key={person.id}
          className="flex min-h-14 items-center justify-between gap-3 border-separator/60 border-b py-2 last:border-b-0"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-medium text-sm">
              {person.name || (person.email ?? t("deleted"))}
            </span>
            {person.name && person.email ? (
              <span className="truncate text-muted-foreground text-xs">
                {person.email}
              </span>
            ) : null}
          </span>
          <PersonState person={person} />
        </li>
      ))}
    </ul>
  );
}

function PersonState({ person }: { person: ReferralRowView }) {
  const t = useTranslations("referrals.states");
  const locale = useLocale();
  const amount = formatCredits(person.creditMicros, locale);
  const rewarded = person.state === "rewarded" && person.creditMicros > 0;
  return (
    <span
      data-slot="referral-state"
      data-state={person.state}
      className={cn(
        "shrink-0 text-sm tabular-nums",
        rewarded
          ? "font-medium text-success-soft-foreground"
          : "text-muted-foreground",
      )}
    >
      {person.state === "pending" && person.dueLabel
        ? t("due", { amount, date: person.dueLabel })
        : t(person.state, { amount })}
    </span>
  );
}

const SKELETON_ROWS = ["first", "second", "third"];

/** The page's shape while it loads. */
export function ReferralsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-hidden="true">
      <Skeleton className="-mt-4 h-5 w-80 max-w-full" />
      <Skeleton className="h-44 w-full rounded-3xl" />
      <div className="flex flex-col gap-4">
        {SKELETON_ROWS.map((row) => (
          <Skeleton key={row} className="h-8 w-full" />
        ))}
      </div>
    </div>
  );
}

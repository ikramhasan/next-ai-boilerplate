"use client";

import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useConfettiBurst } from "@/hooks/use-confetti-burst";
import { useEarlyInput } from "@/hooks/use-early-input";
import type { AppHref } from "@/i18n/navigation";

/*
 * The sign-up page while sign-ups are closed: one address and the human
 * check, then "You're on the list". Presentational (the page's
 * `WaitlistForm` sends it); safe in stories.
 */

export type WaitlistViewProps = {
  captcha: ReactNode;
  /** The "Sign in" link (carries the return path). */
  signInHref?: AppHref;
  /** Stories: open on the confirmation for this address. */
  defaultJoined?: string;
  defaultError?: { message: string; field?: string };
  onSubmit: (email: string) => Promise<SubmitResult>;
};

export function WaitlistView({
  captcha,
  signInHref = "/sign-in",
  defaultJoined,
  defaultError,
  onSubmit,
}: WaitlistViewProps) {
  const t = useTranslations("auth.waitlist");
  const tCommon = useTranslations("auth.common");
  const tSignUp = useTranslations("auth.signUp");
  const [email, setEmail] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  useEarlyInput(emailInput, email, setEmail);
  const [joined, setJoined] = useState<string | null>(defaultJoined ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(defaultError ?? null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const address = email.trim();
    const result = await onSubmit(address);
    setPending(false);
    if (result.ok) {
      setJoined(address);
    } else {
      setError({ message: result.error, field: result.field });
    }
  }

  const footer = tSignUp.rich("footer", {
    link: (chunks) => <AuthLink href={signInHref}>{chunks}</AuthLink>,
  });

  if (joined !== null) {
    return <WaitlistJoined email={joined} footer={footer} />;
  }

  const emailInvalid = error?.field === "email";
  return (
    <AuthCard title={t("title")} footer={footer}>
      <form
        onSubmit={submit}
        className="flex flex-col gap-4"
        data-testid="waitlist"
        noValidate
      >
        <Field data-invalid={emailInvalid || undefined}>
          <FieldLabel htmlFor="waitlist-email">{tCommon("email")}</FieldLabel>
          <Input
            ref={emailInput}
            id="waitlist-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={emailInvalid || undefined}
          />
          {emailInvalid ? <FieldError>{error.message}</FieldError> : null}
        </Field>
        {captcha}
        {error && !emailInvalid ? (
          <FormMessage>{error.message}</FormMessage>
        ) : null}
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? <Spinner /> : null}
          {t("submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

/**
 * "You're on the list": the check pops in and draws its tick, a ring
 * pulses out once, confetti bursts from it, then the title and the line
 * rise in. Reduced motion keeps a plain fade and no confetti.
 */
function WaitlistJoined({
  email,
  footer,
}: {
  email: string;
  footer: ReactNode;
}) {
  const t = useTranslations("auth.waitlist");
  const badge = useRef<HTMLSpanElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useConfettiBurst(badge, 180);
  // The form that had focus is gone: move it to the new state, so screen
  // readers read it and the keyboard continues from here.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <AuthCard
      icon={
        <span
          ref={badge}
          className="relative flex size-16 items-center justify-center"
        >
          <span
            aria-hidden
            className="absolute inset-0 rounded-full bg-success-soft opacity-0 motion-safe:animate-success-ring"
          />
          <span className="relative flex size-16 items-center justify-center rounded-full bg-success-soft text-success-soft-foreground motion-safe:animate-success-pop motion-reduce:animate-fade-in">
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-8"
            >
              <path
                d="M5 12.5 9.5 17 19 7.5"
                pathLength={1}
                className="[stroke-dasharray:1] motion-safe:animate-check-draw"
              />
            </svg>
          </span>
        </span>
      }
      title={
        <h1
          ref={heading}
          tabIndex={-1}
          className="outline-none motion-safe:animate-rise-in motion-safe:[animation-delay:120ms] motion-reduce:animate-fade-in"
        >
          {t("doneTitle")}
        </h1>
      }
      description={
        <span
          role="status"
          data-testid="waitlist-joined"
          className="block motion-safe:animate-rise-in motion-safe:[animation-delay:180ms] motion-reduce:animate-fade-in"
        >
          {t.rich("doneBody", {
            email,
            b: (chunks) => (
              <span className="font-medium text-foreground [overflow-wrap:anywhere]">
                {chunks}
              </span>
            ),
          })}
        </span>
      }
      footer={footer}
    />
  );
}

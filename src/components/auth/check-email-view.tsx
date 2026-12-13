"use client";

import { MailIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

const COOLDOWN_SECONDS = 60;

export type CheckEmailViewProps = {
  /** The address we sent to, if this tab knows it. */
  email: string | null;
  /** "unverified": arrived from a sign-in on an unconfirmed account. */
  reason?: "sign-up" | "unverified";
  captcha: ReactNode;
  defaultCooldown?: number;
  onResend: (email: string) => Promise<SubmitResult>;
};

export function CheckEmailView({
  email,
  reason = "sign-up",
  captcha,
  defaultCooldown = 0,
  onResend,
}: CheckEmailViewProps) {
  const [address, setAddress] = useState(email ?? "");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(defaultCooldown);
  const [message, setMessage] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      const result = await onResend(address.trim());
      if (result.ok) {
        setCooldown(COOLDOWN_SECONDS);
        setMessage({
          tone: "success",
          text: "If that address has an unconfirmed account, a new link is on its way.",
        });
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "Something went wrong. Try again." });
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Check your inbox"
      description={
        reason === "unverified"
          ? "Confirm your email address before signing in. We just sent you a new link."
          : "We sent you a link to confirm your email address. It expires in 60 minutes."
      }
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      <div className="flex items-center gap-3 rounded-2xl bg-surface-secondary p-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-default">
          <MailIcon aria-hidden className="size-5" />
        </span>
        <p className="min-w-0 text-pretty text-sm">
          {email ? (
            <>
              Sent to <span className="break-all font-medium">{email}</span>
            </>
          ) : (
            "Open the email and follow the link. Check your spam folder if it is not there."
          )}
        </p>
      </div>
      {message ? (
        <FormMessage tone={message.tone}>{message.text}</FormMessage>
      ) : null}
      <form className="flex flex-col gap-4" onSubmit={resend} noValidate>
        {email ? null : (
          <Field>
            <FieldLabel htmlFor="check-email-address">Email</FieldLabel>
            <Input
              id="check-email-address"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </Field>
        )}
        {captcha}
        <Button
          type="submit"
          variant="secondary"
          className="w-full"
          disabled={pending || cooldown > 0 || address.trim() === ""}
        >
          {pending ? <Spinner /> : null}
          {cooldown > 0 ? (
            <span className="tabular-nums">Resend in {cooldown}s</span>
          ) : (
            "Resend the link"
          )}
        </Button>
      </form>
    </AuthCard>
  );
}

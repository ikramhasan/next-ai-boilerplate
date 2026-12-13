"use client";

import { MailCheckIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

export type ForgotPasswordViewProps = {
  captcha: ReactNode;
  /** Show the "sent" state straight away (stories). */
  defaultSentTo?: string;
  defaultError?: string;
  onSubmit: (email: string) => Promise<SubmitResult>;
};

export function ForgotPasswordView({
  captcha,
  defaultSentTo,
  defaultError,
  onSubmit,
}: ForgotPasswordViewProps) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(defaultSentTo ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(defaultError ?? null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(email.trim());
      if (result.ok) {
        setSentTo(email.trim());
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <AuthCard
        title="Check your inbox"
        description="If an account uses that address, we sent it a link to choose a new password. The link expires in 30 minutes."
        footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
      >
        <div className="flex items-center gap-3 rounded-2xl bg-surface-secondary p-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-default">
            <MailCheckIcon aria-hidden className="size-5" />
          </span>
          <p className="min-w-0 text-sm">
            Sent to <span className="break-all font-medium">{sentTo}</span>
          </p>
        </div>
        <Button
          variant="ghost"
          className="w-full"
          onClick={() => setSentTo(null)}
        >
          Use a different email
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we will send you a link to choose a new password."
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      {error ? <FormMessage>{error}</FormMessage> : null}
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field>
          <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
          <Input
            id="forgot-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        {captcha}
        <Button
          type="submit"
          className="w-full"
          disabled={pending || email.trim() === ""}
        >
          {pending ? <Spinner /> : null}
          Send reset link
        </Button>
      </form>
    </AuthCard>
  );
}

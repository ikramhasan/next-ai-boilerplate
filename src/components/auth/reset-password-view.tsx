"use client";

import { CircleAlertIcon } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import {
  FormMessage,
  PasswordInput,
  type SubmitResult,
} from "@/components/auth/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { PASSWORD_RULES } from "@/lib/auth/config";

export type ResetPasswordViewProps = {
  /** False when the link has no token (or Better Auth flagged it invalid). */
  hasToken: boolean;
  defaultError?: { message: string; field?: string };
  onSubmit: (password: string) => Promise<SubmitResult>;
};

export function ResetPasswordView({
  hasToken,
  defaultError,
  onSubmit,
}: ResetPasswordViewProps) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(defaultError ?? null);

  if (!hasToken) {
    return (
      <AuthCard
        title="This link does not work"
        description="Reset links work once and expire after 30 minutes. Request a new one."
        footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
      >
        <div className="flex justify-center py-2">
          <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger-soft-foreground">
            <CircleAlertIcon aria-hidden className="size-6" />
          </span>
        </div>
        <Link
          href="/forgot-password"
          className={buttonVariants({ className: "w-full" })}
        >
          Request a new link
        </Link>
      </AuthCard>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) {
      setError({ message: "The passwords do not match.", field: "confirm" });
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(password);
      if (!result.ok) {
        setError({ message: result.error, field: result.field });
        setPending(false);
      }
    } catch {
      setError({ message: "Something went wrong. Try again." });
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Choose a new password"
      description="Resetting signs you out on every device."
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      {error && !error.field ? (
        <FormMessage>{error.message}</FormMessage>
      ) : null}
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {/* Lets password managers file the new password under the account. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          readOnly
        />
        <Field data-invalid={error?.field === "password" || undefined}>
          <FieldLabel htmlFor="reset-password">New password</FieldLabel>
          <PasswordInput
            id="reset-password"
            name="new-password"
            autoComplete="new-password"
            required
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={error?.field === "password" || undefined}
          />
          {error?.field === "password" ? (
            <FieldError>{error.message}</FieldError>
          ) : (
            <FieldDescription>
              At least {PASSWORD_RULES.min} characters.
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={error?.field === "confirm" || undefined}>
          <FieldLabel htmlFor="reset-password-confirm">
            Confirm new password
          </FieldLabel>
          <PasswordInput
            id="reset-password-confirm"
            name="confirm-password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            aria-invalid={error?.field === "confirm" || undefined}
          />
          {error?.field === "confirm" ? (
            <FieldError>{error.message}</FieldError>
          ) : null}
        </Field>
        <Button
          type="submit"
          className="w-full"
          disabled={pending || !password || !confirm}
        >
          {pending ? <Spinner /> : null}
          Reset password
        </Button>
      </form>
    </AuthCard>
  );
}

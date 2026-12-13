"use client";

import { type FormEvent, useState } from "react";
import {
  FormMessage,
  PasswordInput,
  type SubmitResult,
} from "@/components/auth/form-parts";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { PASSWORD_RULES } from "@/lib/auth/config";

export type PasswordSectionProps = {
  email: string;
  onChangePassword: (values: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<SubmitResult>;
};

export function PasswordSection({
  email,
  onChangePassword,
}: PasswordSectionProps) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{
    tone: "error" | "success";
    text: string;
    field?: string;
  } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next !== confirm) {
      setStatus({
        tone: "error",
        text: "The new passwords do not match.",
        field: "confirm",
      });
      return;
    }
    setPending(true);
    setStatus(null);
    try {
      const result = await onChangePassword({
        currentPassword: current,
        newPassword: next,
      });
      if (result.ok) {
        setCurrent("");
        setNext("");
        setConfirm("");
        setStatus({
          tone: "success",
          text: "Password changed. Your other devices were signed out.",
        });
      } else {
        setStatus({ tone: "error", text: result.error, field: result.field });
      }
    } catch {
      setStatus({ tone: "error", text: "Something went wrong. Try again." });
    } finally {
      setPending(false);
    }
  }

  const fieldError = (field: string) =>
    status?.tone === "error" && status.field === field ? (
      <FieldError>{status.text}</FieldError>
    ) : null;

  return (
    <SettingsSection
      id="password"
      title="Password"
      description="Changing it signs you out on your other devices."
    >
      {status && !status.field ? (
        <FormMessage tone={status.tone}>{status.text}</FormMessage>
      ) : null}
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={email}
          readOnly
          hidden
        />
        <Field data-invalid={status?.field === "currentPassword" || undefined}>
          <FieldLabel htmlFor="password-current">Current password</FieldLabel>
          <PasswordInput
            id="password-current"
            name="current-password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          {fieldError("currentPassword")}
        </Field>
        <Field data-invalid={status?.field === "password" || undefined}>
          <FieldLabel htmlFor="password-new">New password</FieldLabel>
          <PasswordInput
            id="password-new"
            name="new-password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            aria-invalid={status?.field === "password" || undefined}
          />
          {fieldError("password") ?? (
            <FieldDescription>
              At least {PASSWORD_RULES.min} characters.
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={status?.field === "confirm" || undefined}>
          <FieldLabel htmlFor="password-confirm">
            Confirm new password
          </FieldLabel>
          <PasswordInput
            id="password-confirm"
            name="confirm-password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            aria-invalid={status?.field === "confirm" || undefined}
          />
          {fieldError("confirm")}
        </Field>
        <Button
          type="submit"
          className="sm:w-fit"
          disabled={pending || !current || !next || !confirm}
        >
          {pending ? <Spinner /> : null}
          Change password
        </Button>
      </form>
    </SettingsSection>
  );
}

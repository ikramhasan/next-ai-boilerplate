"use client";

import { useTranslations } from "next-intl";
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
  const t = useTranslations("settings.password");
  const tErrors = useTranslations("errors");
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
        text: t("mismatch"),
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
          text: t("changed"),
        });
      } else {
        setStatus({ tone: "error", text: result.error, field: result.field });
      }
    } catch {
      setStatus({ tone: "error", text: tErrors("generic") });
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
      title={t("title")}
      description={t("description")}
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
          <FieldLabel htmlFor="password-current">{t("current")}</FieldLabel>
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
          <FieldLabel htmlFor="password-new">{t("new")}</FieldLabel>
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
              {t("minLength", { min: PASSWORD_RULES.min })}
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={status?.field === "confirm" || undefined}>
          <FieldLabel htmlFor="password-confirm">{t("confirm")}</FieldLabel>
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
          {t("submit")}
        </Button>
      </form>
    </SettingsSection>
  );
}

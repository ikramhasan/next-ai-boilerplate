"use client";

import { CircleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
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
import { Link } from "@/i18n/navigation";
import { PASSWORD_RULES } from "@/lib/auth/config";

/** How long a reset link works (`RESET_PASSWORD_TTL` in auth.ts). */
const LINK_MINUTES = 30;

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
  const t = useTranslations("auth.resetPassword");
  const tCommon = useTranslations("auth.common");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(defaultError ?? null);

  if (!hasToken) {
    return (
      <AuthCard
        title={t("invalidTitle")}
        description={t("invalidDescription", { minutes: LINK_MINUTES })}
        footer={<AuthLink href="/sign-in">{tCommon("backToSignIn")}</AuthLink>}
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
          {t("requestNew")}
        </Link>
      </AuthCard>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) {
      setError({ message: t("mismatch"), field: "confirm" });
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
      setError({ message: tCommon("genericError") });
      setPending(false);
    }
  }

  return (
    <AuthCard
      title={t("title")}
      description={t("description")}
      footer={<AuthLink href="/sign-in">{tCommon("backToSignIn")}</AuthLink>}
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
          <FieldLabel htmlFor="reset-password">{t("newPassword")}</FieldLabel>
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
              {t("passwordHint", { min: PASSWORD_RULES.min })}
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={error?.field === "confirm" || undefined}>
          <FieldLabel htmlFor="reset-password-confirm">
            {t("confirmPassword")}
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
          {t("submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

"use client";

import { BanIcon, FingerprintIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import {
  FormMessage,
  PasswordInput,
  type SubmitResult,
} from "@/components/auth/form-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { useEarlyInput } from "@/hooks/use-early-input";
import type { AppHref } from "@/i18n/navigation";

export type SignInMethod = "email" | "passkey" | "google";

export type SignInViewProps = {
  /** From the last-login-method cookie; null when unknown. */
  lastMethod: SignInMethod | null;
  googleEnabled?: boolean;
  /** The Turnstile widget (a placeholder in stories). */
  captcha: ReactNode;
  /** Shown above the form on arrival (e.g. "Your session ended"). */
  notice?: string;
  /** The "Create an account" link (carries the return path). */
  signUpHref?: AppHref;
  defaultEmail?: string;
  defaultError?: string;
  /** The field `defaultError` belongs to (`account`: a suspended account). */
  defaultErrorField?: string;
  onPasswordSignIn: (values: {
    email: string;
    password: string;
  }) => Promise<SubmitResult>;
  onPasskeySignIn: () => Promise<SubmitResult>;
  onGoogleSignIn?: () => Promise<SubmitResult>;
};

function LastUsed() {
  const t = useTranslations("auth.signIn");
  return (
    <Badge variant="soft" color="accent" size="sm">
      {t("lastUsed")}
    </Badge>
  );
}

export function SignInView({
  lastMethod,
  googleEnabled = false,
  captcha,
  notice,
  signUpHref = "/sign-up",
  defaultEmail = "",
  defaultError,
  defaultErrorField,
  onPasswordSignIn,
  onPasskeySignIn,
  onGoogleSignIn,
}: SignInViewProps) {
  const t = useTranslations("auth.signIn");
  const tCommon = useTranslations("auth.common");
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  // What was typed (or autofilled) before hydration counts.
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  useEarlyInput(emailInput, email, setEmail);
  useEarlyInput(passwordInput, password, setPassword);
  const [pending, setPending] = useState<SignInMethod | null>(null);
  const [error, setError] = useState<{
    message: string;
    field?: string;
  } | null>(
    defaultError ? { message: defaultError, field: defaultErrorField } : null,
  );

  async function run(
    method: SignInMethod,
    action: () => Promise<SubmitResult>,
  ) {
    setPending(method);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError({ message: result.error, field: result.field });
        setPending(null);
      }
      // On success the container navigates away; keep the spinner until then.
    } catch {
      setError({ message: tCommon("genericError") });
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("email", () => onPasswordSignIn({ email, password }));
  }

  const busy = pending !== null;
  const invalid = (field: string) => error?.field === field || undefined;
  const fieldError = (field: string) =>
    error?.field === field ? <FieldError>{error.message}</FieldError> : null;

  return (
    <AuthCard
      title={t("title")}
      description={t("description")}
      footer={t.rich("footer", {
        link: (chunks) => <AuthLink href={signUpHref}>{chunks}</AuthLink>,
      })}
    >
      {notice ? <FormMessage tone="info">{notice}</FormMessage> : null}
      {error && !error.field ? (
        <FormMessage>{error.message}</FormMessage>
      ) : null}
      {error?.field === "account" ? (
        <Alert
          variant="destructive"
          role="alert"
          data-testid="account-suspended"
        >
          <BanIcon />
          <AlertTitle>{t("suspendedTitle")}</AlertTitle>
          <AlertDescription className="text-pretty">
            {error.message}
          </AlertDescription>
        </Alert>
      ) : null}

      <OtherMethods
        lastMethod={lastMethod}
        pending={pending}
        onPasskey={() => void run("passkey", onPasskeySignIn)}
        onGoogle={
          googleEnabled && onGoogleSignIn
            ? () => void run("google", onGoogleSignIn)
            : undefined
        }
      />

      <div className="flex items-center gap-3 text-muted-foreground text-xs">
        <Separator className="flex-1" />
        {t("orWithEmail")}
        {lastMethod === "email" ? <LastUsed /> : null}
        <Separator className="flex-1" />
      </div>

      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field data-invalid={invalid("email")}>
          <FieldLabel htmlFor="sign-in-email">{tCommon("email")}</FieldLabel>
          <Input
            ref={emailInput}
            id="sign-in-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username webauthn"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={invalid("email")}
          />
          {fieldError("email")}
        </Field>
        <Field data-invalid={invalid("password")}>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="sign-in-password">
              {tCommon("password")}
            </FieldLabel>
            <AuthLink href="/forgot-password">{t("forgotPassword")}</AuthLink>
          </div>
          <PasswordInput
            ref={passwordInput}
            id="sign-in-password"
            name="password"
            autoComplete="current-password webauthn"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={invalid("password")}
          />
          {fieldError("password")}
        </Field>
        {captcha}
        {fieldError("captcha")}
        <Button type="submit" className="w-full" disabled={busy}>
          {pending === "email" ? <Spinner /> : null}
          {t("submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

function OtherMethods({
  lastMethod,
  pending,
  onPasskey,
  onGoogle,
}: {
  lastMethod: SignInMethod | null;
  pending: SignInMethod | null;
  onPasskey: () => void;
  onGoogle?: () => void;
}) {
  const t = useTranslations("auth.signIn");
  const busy = pending !== null;
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        disabled={busy}
        onClick={onPasskey}
      >
        {pending === "passkey" ? <Spinner /> : <FingerprintIcon />}
        {t("passkey")}
        {lastMethod === "passkey" ? <LastUsed /> : null}
      </Button>
      {onGoogle ? (
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          disabled={busy}
          onClick={onGoogle}
        >
          {pending === "google" ? <Spinner /> : null}
          {t("google")}
          {lastMethod === "google" ? <LastUsed /> : null}
        </Button>
      ) : null}
    </div>
  );
}

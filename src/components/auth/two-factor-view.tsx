"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";
import type { AppHref } from "@/i18n/navigation";

type Mode = "totp" | "backup";

export type TwoFactorViewProps = {
  defaultMode?: Mode;
  defaultError?: string;
  /** The "Back to sign in" link (carries the return path). */
  signInHref?: AppHref;
  onVerifyTotp: (code: string) => Promise<SubmitResult>;
  onVerifyBackupCode: (code: string) => Promise<SubmitResult>;
};

export function TwoFactorView({
  defaultMode = "totp",
  defaultError,
  signInHref = "/sign-in",
  onVerifyTotp,
  onVerifyBackupCode,
}: TwoFactorViewProps) {
  const t = useTranslations("auth.twoFactor");
  const tCommon = useTranslations("auth.common");
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(defaultError ?? null);

  async function verify(value: string) {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result =
        mode === "totp"
          ? await onVerifyTotp(value)
          : await onVerifyBackupCode(value);
      if (!result.ok) {
        setError(result.error);
        setCode("");
        setPending(false);
      }
    } catch {
      setError(tCommon("genericError"));
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verify(code.trim());
  }

  function switchMode(next: Mode) {
    setMode(next);
    setCode("");
    setError(null);
  }

  return (
    <AuthCard
      title={t("title")}
      description={
        mode === "totp" ? t("totpDescription") : t("backupDescription")
      }
      footer={<AuthLink href={signInHref}>{tCommon("backToSignIn")}</AuthLink>}
    >
      {error ? <FormMessage>{error}</FormMessage> : null}
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {mode === "totp" ? (
          <Field>
            <FieldLabel htmlFor="two-factor-code" className="sr-only">
              {t("codeLabel")}
            </FieldLabel>
            <InputOTP
              id="two-factor-code"
              maxLength={6}
              inputMode="numeric"
              pattern="^[0-9]*$"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={setCode}
              onComplete={(value: string) => void verify(value)}
              disabled={pending}
              aria-invalid={error ? true : undefined}
            >
              <InputOTPGroup className="w-full">
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <InputOTPSlot key={index} index={index} className="flex-1" />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </Field>
        ) : (
          <Field>
            <FieldLabel htmlFor="two-factor-backup">
              {t("backupLabel")}
            </FieldLabel>
            <Input
              id="two-factor-backup"
              name="backup-code"
              data-replay="hide"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              className="font-mono tracking-wider"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-invalid={error ? true : undefined}
            />
            <FieldDescription>{t("backupHint")}</FieldDescription>
          </Field>
        )}
        <Button
          type="submit"
          className="w-full"
          disabled={pending || code.trim().length === 0}
        >
          {pending ? <Spinner /> : null}
          {t("verify")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          onClick={() => switchMode(mode === "totp" ? "backup" : "totp")}
        >
          {mode === "totp" ? t("useBackup") : t("useApp")}
        </Button>
      </form>
    </AuthCard>
  );
}

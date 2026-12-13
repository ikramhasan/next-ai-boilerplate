"use client";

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

type Mode = "totp" | "backup";

export type TwoFactorViewProps = {
  defaultMode?: Mode;
  defaultError?: string;
  onVerifyTotp: (code: string) => Promise<SubmitResult>;
  onVerifyBackupCode: (code: string) => Promise<SubmitResult>;
};

export function TwoFactorView({
  defaultMode = "totp",
  defaultError,
  onVerifyTotp,
  onVerifyBackupCode,
}: TwoFactorViewProps) {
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
      setError("Something went wrong. Try again.");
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
      title="Two-factor authentication"
      description={
        mode === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : "Enter one of the backup codes you saved when you set up two-factor authentication. Each code works once."
      }
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      {error ? <FormMessage>{error}</FormMessage> : null}
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {mode === "totp" ? (
          <Field>
            <FieldLabel htmlFor="two-factor-code" className="sr-only">
              Authentication code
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
            <FieldLabel htmlFor="two-factor-backup">Backup code</FieldLabel>
            <Input
              id="two-factor-backup"
              name="backup-code"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              className="font-mono tracking-wider"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-invalid={error ? true : undefined}
            />
            <FieldDescription>
              Ten characters with a dash, like aB3dE-fG4hI.
            </FieldDescription>
          </Field>
        )}
        <Button
          type="submit"
          className="w-full"
          disabled={pending || code.trim().length === 0}
        >
          {pending ? <Spinner /> : null}
          Verify
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          onClick={() => switchMode(mode === "totp" ? "backup" : "totp")}
        >
          {mode === "totp"
            ? "Use a backup code instead"
            : "Use your authenticator app"}
        </Button>
      </form>
    </AuthCard>
  );
}

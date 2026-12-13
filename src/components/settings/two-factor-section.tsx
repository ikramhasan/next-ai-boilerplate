"use client";

import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { PasswordDialog } from "@/components/settings/password-dialog";
import { QrCode } from "@/components/settings/qr-code";
import { SettingsSection } from "@/components/settings/settings-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";
import { siteConfig } from "@/config/site";

type EnableTwoFactorResult =
  | { ok: true; totpURI: string; backupCodes: string[] }
  | { ok: false; error: string };

type BackupCodesResult =
  | { ok: true; backupCodes: string[] }
  | { ok: false; error: string };

export type TwoFactorSectionProps = {
  enabled: boolean;
  email: string;
  onEnable: (password: string) => Promise<EnableTwoFactorResult>;
  onVerify: (code: string) => Promise<SubmitResult>;
  onDisable: (password: string) => Promise<SubmitResult>;
  onRegenerateBackupCodes: (password: string) => Promise<BackupCodesResult>;
};

type Step =
  | { name: "idle" }
  | { name: "password"; purpose: "enable" | "disable" | "codes" }
  | { name: "scan"; totpURI: string; backupCodes: string[] }
  | { name: "codes"; backupCodes: string[]; fresh: boolean };

function secretFrom(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

/** The TOTP secret in groups of four, for typing it in by hand. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

function BackupCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl bg-surface-secondary p-4 font-mono text-sm tabular-nums">
        {codes.map((code) => (
          <li key={code} className="select-all">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([`${siteConfig.name} backup codes\n\n${text}\n`], {
                type: "text/plain",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "backup-codes.txt";
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          <DownloadIcon />
          Download
        </Button>
      </div>
    </div>
  );
}

function ScanStep({
  totpURI,
  onVerify,
  onCancel,
}: {
  totpURI: string;
  onVerify: (code: string) => Promise<SubmitResult>;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const secret = secretFrom(totpURI);

  async function verify(value: string) {
    if (pending || value.length !== 6) {
      return;
    }
    setPending(true);
    setError(null);
    const result = await onVerify(value).catch(() => ({
      ok: false as const,
      error: "Something went wrong. Try again.",
    }));
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      setCode("");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verify(code);
  }

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle>Scan with your authenticator app</DialogTitle>
        <DialogDescription>
          Use an app like 1Password, Google Authenticator or Authy, then enter
          the 6-digit code it shows.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col items-center gap-4">
        <QrCode
          value={totpURI}
          label="QR code for your authenticator app"
          className="size-44 rounded-xl"
        />
        <details className="w-full text-sm">
          <summary className="cursor-pointer rounded text-muted-foreground outline-none focus-visible:focus-ring">
            Can't scan? Enter the key instead
          </summary>
          <code className="mt-2 block select-all break-all rounded-xl bg-surface-secondary p-3 font-mono text-xs">
            {groupSecret(secret)}
          </code>
        </details>
        {error ? <FormMessage>{error}</FormMessage> : null}
        <Field className="w-full">
          <FieldLabel htmlFor="totp-enroll-code">Code from the app</FieldLabel>
          <InputOTP
            id="totp-enroll-code"
            maxLength={6}
            inputMode="numeric"
            pattern="^[0-9]*$"
            autoComplete="one-time-code"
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
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="tertiary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || code.length !== 6}>
          {pending ? <Spinner /> : null}
          Turn on
        </Button>
      </DialogFooter>
    </form>
  );
}

type Purpose = "enable" | "disable" | "codes";

const PASSWORD_COPY: Record<
  Purpose,
  { title: string; description: string; confirm: string }
> = {
  enable: {
    title: "Set up two-factor authentication",
    description: "Confirm your password to continue.",
    confirm: "Continue",
  },
  disable: {
    title: "Turn off two-factor authentication?",
    description: "Your account will be protected by your password alone.",
    confirm: "Turn off",
  },
  codes: {
    title: "Create new backup codes",
    description: "Your current backup codes will stop working.",
    confirm: "Create codes",
  },
};

function CodesStep({
  codes,
  fresh,
  onDone,
}: {
  codes: string[];
  fresh: boolean;
  onDone: () => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {fresh ? "Two-factor authentication is on" : "Your new backup codes"}
        </DialogTitle>
        <DialogDescription>
          Save these codes somewhere safe. Each one signs you in once if you
          lose your authenticator app. This is the only time they are shown.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <BackupCodes codes={codes} />
      </DialogBody>
      <DialogFooter>
        <Button className="w-full sm:w-auto" onClick={onDone}>
          I saved them
        </Button>
      </DialogFooter>
    </>
  );
}

function SectionActions({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick: (purpose: Purpose) => void;
}) {
  if (!enabled) {
    return (
      <Button size="sm" onClick={() => onPick("enable")}>
        Set up
      </Button>
    );
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => onPick("codes")}>
        New backup codes
      </Button>
      <Button
        variant="destructive-soft"
        size="sm"
        onClick={() => onPick("disable")}
      >
        Turn off
      </Button>
    </>
  );
}

export function TwoFactorSection({
  enabled,
  email,
  onEnable,
  onVerify,
  onDisable,
  onRegenerateBackupCodes,
}: TwoFactorSectionProps) {
  const [step, setStep] = useState<Step>({ name: "idle" });
  const purpose: Purpose = step.name === "password" ? step.purpose : "enable";
  const copy = PASSWORD_COPY[purpose];
  const close = () => setStep({ name: "idle" });

  async function disable(password: string): Promise<SubmitResult> {
    const result = await onDisable(password);
    if (result.ok) {
      close();
    }
    return result;
  }

  async function regenerate(password: string): Promise<SubmitResult> {
    const result = await onRegenerateBackupCodes(password);
    if (!result.ok) {
      return result;
    }
    setStep({ name: "codes", backupCodes: result.backupCodes, fresh: false });
    return { ok: true };
  }

  async function submitPassword(password: string): Promise<SubmitResult> {
    if (purpose === "disable") {
      return disable(password);
    }
    if (purpose === "codes") {
      return regenerate(password);
    }
    const result = await onEnable(password);
    if (result.ok) {
      setStep({
        name: "scan",
        totpURI: result.totpURI,
        backupCodes: result.backupCodes,
      });
    }
    return result.ok ? { ok: true } : result;
  }

  async function verifyEnrollment(code: string, backupCodes: string[]) {
    const result = await onVerify(code);
    if (result.ok) {
      setStep({ name: "codes", backupCodes, fresh: true });
    }
    return result;
  }

  const closeOnDismiss = (open: boolean) => {
    if (!open) {
      close();
    }
  };

  return (
    <SettingsSection
      id="two-factor"
      title={
        <span className="flex items-center gap-2">
          Two-factor authentication
          <Badge
            variant="soft"
            color={enabled ? "success" : "default"}
            size="sm"
          >
            {enabled ? "On" : "Off"}
          </Badge>
        </span>
      }
      description={
        enabled
          ? "Signing in with your password also asks for a code from your authenticator app."
          : "Add a code from an authenticator app to every password sign-in."
      }
    >
      <div className="flex flex-wrap gap-2">
        <SectionActions
          enabled={enabled}
          onPick={(next) => setStep({ name: "password", purpose: next })}
        />
      </div>

      <PasswordDialog
        open={step.name === "password"}
        onOpenChange={(open) => {
          // A successful submit moves on to the next step first; only a
          // dismissal while still asking for the password goes back to idle.
          if (!open) {
            setStep((current) =>
              current.name === "password" ? { name: "idle" } : current,
            );
          }
        }}
        email={email}
        title={copy.title}
        description={copy.description}
        confirmLabel={copy.confirm}
        destructive={purpose === "disable"}
        onSubmit={submitPassword}
      />

      <Dialog
        open={step.name === "scan" || step.name === "codes"}
        onOpenChange={closeOnDismiss}
      >
        <DialogContent className="sm:max-w-[420px]">
          {step.name === "scan" ? (
            <ScanStep
              totpURI={step.totpURI}
              onCancel={close}
              onVerify={(code) => verifyEnrollment(code, step.backupCodes)}
            />
          ) : null}
          {step.name === "codes" ? (
            <CodesStep
              codes={step.backupCodes}
              fresh={step.fresh}
              onDone={close}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

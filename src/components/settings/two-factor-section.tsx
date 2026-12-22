"use client";

import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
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
import { Input } from "@/components/ui/input";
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
  { ok: true; backupCodes: string[] } | { ok: false; error: string };

export type TwoFactorSectionProps = {
  enabled: boolean;
  email: string;
  onEnable: (password: string) => Promise<EnableTwoFactorResult>;
  onVerify: (code: string) => Promise<SubmitResult>;
  /** Both take the password and a code from the app or a backup code. */
  onDisable: (password: string, code: string) => Promise<SubmitResult>;
  onRegenerateBackupCodes: (
    password: string,
    code: string,
  ) => Promise<BackupCodesResult>;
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
  const t = useTranslations("settings.twoFactor.backupCodes");
  const tActions = useTranslations("common.actions");
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="flex flex-col gap-3">
      <ul
        className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl bg-surface-secondary p-4 font-mono text-sm tabular-nums"
        data-replay="hide"
      >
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
          {copied ? tActions("copied") : tActions("copy")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob(
                [`${t("fileHeading", { app: siteConfig.name })}\n\n${text}\n`],
                { type: "text/plain" },
              ),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "backup-codes.txt";
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          <DownloadIcon />
          {t("download")}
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
  const t = useTranslations("settings.twoFactor.scan");
  const tActions = useTranslations("common.actions");
  const tErrors = useTranslations("errors");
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
      error: tErrors("generic"),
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
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col items-center gap-4">
        <QrCode
          value={totpURI}
          label={t("qrLabel")}
          className="size-44 rounded-xl"
        />
        <details className="w-full text-sm">
          <summary className="cursor-pointer rounded text-muted-foreground outline-none focus-visible:focus-ring">
            {t("manual")}
          </summary>
          <code
            className="mt-2 block select-all break-all rounded-xl bg-surface-secondary p-3 font-mono text-xs"
            data-replay="hide"
          >
            {groupSecret(secret)}
          </code>
        </details>
        {error ? <FormMessage>{error}</FormMessage> : null}
        <Field className="w-full">
          <FieldLabel htmlFor="totp-enroll-code">{t("code")}</FieldLabel>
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
          {tActions("cancel")}
        </Button>
        <Button type="submit" disabled={pending || code.length !== 6}>
          {pending ? <Spinner /> : null}
          {t("turnOn")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Each purpose's password dialog: `settings.twoFactor.<purpose>.*`. */
type Purpose = "enable" | "disable" | "codes";

function CodesStep({
  codes,
  fresh,
  onDone,
}: {
  codes: string[];
  fresh: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("settings.twoFactor.backupCodes");
  return (
    <>
      <DialogHeader>
        <DialogTitle>{fresh ? t("freshTitle") : t("newTitle")}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <BackupCodes codes={codes} />
      </DialogBody>
      <DialogFooter>
        <Button className="w-full sm:w-auto" onClick={onDone}>
          {t("done")}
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
  const t = useTranslations("settings.twoFactor");
  if (!enabled) {
    return (
      <Button size="sm" onClick={() => onPick("enable")}>
        {t("setUp")}
      </Button>
    );
  }
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => onPick("codes")}>
        {t("newCodes")}
      </Button>
      <Button
        variant="destructive-soft"
        size="sm"
        onClick={() => onPick("disable")}
      >
        {t("turnOff")}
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
  const t = useTranslations("settings.twoFactor");
  const tPassword = useTranslations("settings.passwordDialog");
  const codeId = useId();
  const [step, setStep] = useState<Step>({ name: "idle" });
  // Turning it off and new backup codes also take a code: the password
  // alone (a stolen one, with a stolen session) must not undo two-factor.
  const [code, setCode] = useState("");
  const purpose: Purpose = step.name === "password" ? step.purpose : "enable";
  const needsCode = purpose !== "enable";
  const close = () => {
    setStep({ name: "idle" });
    setCode("");
  };

  async function disable(password: string): Promise<SubmitResult> {
    const result = await onDisable(password, code.trim());
    if (result.ok) {
      close();
    }
    return result;
  }

  async function regenerate(password: string): Promise<SubmitResult> {
    const result = await onRegenerateBackupCodes(password, code.trim());
    if (!result.ok) {
      return result;
    }
    setCode("");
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
          {t("title")}
          <Badge
            variant="soft"
            color={enabled ? "success" : "default"}
            size="sm"
          >
            {enabled ? t("on") : t("off")}
          </Badge>
        </span>
      }
      description={enabled ? t("descriptionOn") : t("descriptionOff")}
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
            setCode("");
          }
        }}
        email={email}
        ready={!needsCode || code.trim().length > 0}
        after={
          needsCode ? (
            <Field>
              <FieldLabel htmlFor={codeId}>
                {tPassword("twoFactorCode")}
              </FieldLabel>
              <Input
                id={codeId}
                name="totp"
                autoComplete="one-time-code"
                spellCheck={false}
                autoCapitalize="off"
                maxLength={64}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
          ) : null
        }
        title={t(`${purpose}.title`)}
        description={t(`${purpose}.description`)}
        confirmLabel={t(`${purpose}.confirm`)}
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

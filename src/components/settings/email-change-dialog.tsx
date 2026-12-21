"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { FormMessage, PasswordInput } from "@/components/auth/form-parts";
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type {
  EmailChangeProgress,
  EmailChangeStep,
} from "@/lib/auth/email-change-types";

type Outcome =
  | { ok: true; data: EmailChangeProgress }
  | { ok: false; error: string };

export type EmailChangeHandlers = {
  onStart: (input: {
    newEmail: string;
    password?: string;
    twoFactorCode?: string;
  }) => Promise<Outcome>;
  onVerify: (code: string) => Promise<Outcome>;
  onResend: () => Promise<Outcome>;
  /** The dialog closed with a request in progress. */
  onCancel: () => void;
  /** The address changed. */
  onChanged: (email: string) => void;
};

type StartFields = { newEmail: string; password: string; twoFactor: string };

const EMPTY: StartFields = { newEmail: "", password: "", twoFactor: "" };

/**
 * Changing the account's email: the new address and proof it's you, then
 * a code from the current address, then one from the new address
 * (`src/lib/auth/email-change.ts`). Controlled by the parent.
 */
export function EmailChangeDialog({
  open,
  onOpenChange,
  email,
  hasPassword,
  twoFactorEnabled,
  handlers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current address. */
  email: string;
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  handlers: EmailChangeHandlers;
}) {
  const t = useTranslations("settings.emailChange");
  const tErrors = useTranslations("errors");
  const [step, setStep] = useState<EmailChangeStep | null>(null);
  const [fields, setFields] = useState<StartFields>(EMPTY);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setStep(null);
    setFields(EMPTY);
    setError(null);
  }

  function change(next: boolean) {
    if (pending) {
      return;
    }
    if (!next) {
      if (step) {
        handlers.onCancel();
      }
      reset();
    }
    onOpenChange(next);
  }

  /** Apply an action's answer; false when it was refused. */
  function apply(outcome: Outcome): boolean {
    if (!outcome.ok) {
      setError(outcome.error);
      return false;
    }
    const { data } = outcome;
    if (data.kind === "done") {
      reset();
      onOpenChange(false);
      handlers.onChanged(data.email);
    } else if (data.kind === "restart") {
      // The address stays typed; the proofs are asked for again.
      setStep(null);
      setFields((previous) => ({ ...EMPTY, newEmail: previous.newEmail }));
      setError(data.error);
    } else {
      setStep(data.step);
      setError(null);
    }
    return true;
  }

  async function run(action: () => Promise<Outcome>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      return apply(await action());
    } catch {
      setError(tErrors("generic"));
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="sm:max-w-[400px]">
        {step ? (
          <CodeStep
            key={step.stage}
            step={step}
            pending={pending}
            error={error}
            onClearError={() => setError(null)}
            onVerify={(code) => run(() => handlers.onVerify(code))}
            onResend={async () => {
              // Through `run`: the dialog stays open and the code locked
              // until the new one is in force.
              let sent = false;
              await run(async () => {
                const outcome = await handlers.onResend();
                sent = outcome.ok && outcome.data.kind === "code";
                return outcome;
              });
              if (sent) {
                toast.add({ title: t("resent"), type: "success" });
              }
              return sent;
            }}
            onCancel={() => change(false)}
          />
        ) : (
          <StartStep
            email={email}
            hasPassword={hasPassword}
            twoFactorEnabled={twoFactorEnabled}
            fields={fields}
            onFieldsChange={setFields}
            pending={pending}
            error={error}
            onSubmit={() =>
              run(() =>
                handlers.onStart({
                  newEmail: fields.newEmail.trim(),
                  password: hasPassword ? fields.password : undefined,
                  twoFactorCode: twoFactorEnabled
                    ? fields.twoFactor.trim()
                    : undefined,
                }),
              )
            }
            onCancel={() => change(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StartStep({
  email,
  hasPassword,
  twoFactorEnabled,
  fields,
  onFieldsChange,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  email: string;
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  fields: StartFields;
  onFieldsChange: (fields: StartFields) => void;
  pending: boolean;
  error: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("settings.emailChange");
  const tPassword = useTranslations("settings.passwordDialog");
  const tActions = useTranslations("common.actions");
  const id = useId();
  const set = (patch: Partial<StartFields>) =>
    onFieldsChange({ ...fields, ...patch });
  const ready =
    fields.newEmail.trim().length > 0 &&
    (!hasPassword || fields.password.length > 0) &&
    (!twoFactorEnabled || fields.twoFactor.trim().length > 0);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready && !pending) {
      onSubmit();
    }
  }

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        {error ? <FormMessage>{error}</FormMessage> : null}
        {/* Lets password managers pick the right entry. */}
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={email}
          readOnly
          hidden
        />
        <Field>
          <FieldLabel htmlFor={`${id}-email`}>{t("newEmail")}</FieldLabel>
          <Input
            id={`${id}-email`}
            type="email"
            name="new-email"
            autoComplete="off"
            autoFocus
            maxLength={254}
            value={fields.newEmail}
            onChange={(event) => set({ newEmail: event.target.value })}
          />
        </Field>
        {hasPassword ? (
          <Field>
            <FieldLabel htmlFor={`${id}-password`}>
              {tPassword("password")}
            </FieldLabel>
            <PasswordInput
              id={`${id}-password`}
              name="password"
              autoComplete="current-password"
              value={fields.password}
              onChange={(event) => set({ password: event.target.value })}
            />
          </Field>
        ) : null}
        {twoFactorEnabled ? (
          <Field>
            <FieldLabel htmlFor={`${id}-totp`}>
              {tPassword("twoFactorCode")}
            </FieldLabel>
            <Input
              id={`${id}-totp`}
              name="totp"
              autoComplete="one-time-code"
              spellCheck={false}
              autoCapitalize="off"
              maxLength={64}
              value={fields.twoFactor}
              onChange={(event) => set({ twoFactor: event.target.value })}
            />
          </Field>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button
          type="button"
          variant="tertiary"
          onClick={onCancel}
          disabled={pending}
        >
          {tActions("cancel")}
        </Button>
        <Button type="submit" disabled={pending || !ready}>
          {pending ? <Spinner /> : null}
          {t("continue")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function CodeStep({
  step,
  pending,
  error,
  onClearError,
  onVerify,
  onResend,
  onCancel,
}: {
  step: EmailChangeStep;
  pending: boolean;
  error: string | null;
  onClearError: () => void;
  /** False when the code was refused: the field clears. */
  onVerify: (code: string) => Promise<boolean>;
  /** True when a new code was sent: the field clears. */
  onResend: () => Promise<boolean>;
  onCancel: () => void;
}) {
  const t = useTranslations("settings.emailChange");
  const tActions = useTranslations("common.actions");
  const id = useId();
  const [code, setCode] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // The field is disabled while a code is checked, which drops focus: give
  // it back once a refusal is on screen, for the next try.
  useEffect(() => {
    if (!pending && error) {
      inputRef.current?.focus();
    }
  }, [pending, error]);

  async function verify(value: string) {
    if (pending) {
      return;
    }
    if (!(await onVerify(value))) {
      setCode("");
    }
  }

  async function resend() {
    if (pending) {
      return;
    }
    if (await onResend()) {
      setCode("");
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void verify(code);
      }}
      className="contents"
    >
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription className="break-words">
          {t.rich("codeSent", {
            email: step.sentTo,
            strong: (chunks) => (
              <strong className="font-medium text-foreground">{chunks}</strong>
            ),
          })}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-3">
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor={`${id}-code`} className="sr-only">
            {t("code")}
          </FieldLabel>
          <InputOTP
            ref={inputRef}
            id={`${id}-code`}
            maxLength={6}
            inputMode="numeric"
            pattern="^[0-9]*$"
            autoComplete="one-time-code"
            autoFocus
            value={code}
            onChange={(value: string) => {
              setCode(value);
              onClearError();
            }}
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
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="self-start text-muted-foreground"
          onClick={() => void resend()}
          disabled={pending}
        >
          {t("resend")}
        </Button>
      </DialogBody>
      <DialogFooter>
        <Button
          type="button"
          variant="tertiary"
          onClick={onCancel}
          disabled={pending}
        >
          {tActions("cancel")}
        </Button>
        <Button type="submit" disabled={pending || code.length !== 6}>
          {pending ? <Spinner /> : null}
          {step.stage === "new" ? t("confirm") : t("continue")}
        </Button>
      </DialogFooter>
    </form>
  );
}

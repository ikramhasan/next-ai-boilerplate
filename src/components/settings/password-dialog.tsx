"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { PasswordInput, type SubmitResult } from "@/components/auth/form-parts";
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
import { Spinner } from "@/components/ui/spinner";

/**
 * Asks for the account password before a sensitive change (confirming
 * identity, turning off two-factor, deleting the account...). Controlled:
 * the parent opens it and gets `onSubmit(password)`; returning `ok` closes it.
 */
export function PasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  email,
  children,
  after,
  ready = true,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Helps password managers pick the right entry. */
  email?: string;
  children?: ReactNode;
  /** Fields after the password (a second-factor code). */
  after?: ReactNode;
  /** False while `after` still needs filling in. */
  ready?: boolean;
  onSubmit: (password: string) => Promise<SubmitResult>;
}) {
  const t = useTranslations("settings.passwordDialog");
  const tActions = useTranslations("common.actions");
  const tErrors = useTranslations("errors");
  const id = useId();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function change(next: boolean) {
    if (pending) {
      return;
    }
    if (!next) {
      setPassword("");
      setError(null);
    }
    onOpenChange(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(password);
      setPending(false);
      if (result.ok) {
        setPassword("");
        onOpenChange(false);
      } else {
        setError(result.error);
      }
    } catch {
      setPending(false);
      setError(tErrors("generic"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="sm:max-w-[400px]">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : null}
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {children}
            {email ? (
              <input
                type="email"
                name="username"
                autoComplete="username"
                value={email}
                readOnly
                hidden
              />
            ) : null}
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-password`}>
                {t("password")}
              </FieldLabel>
              <PasswordInput
                id={`${id}-password`}
                name="password"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={error ? true : undefined}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            {after}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => change(false)}
              disabled={pending}
            >
              {tActions("cancel")}
            </Button>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
              disabled={pending || password.length === 0 || !ready}
            >
              {pending ? <Spinner /> : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

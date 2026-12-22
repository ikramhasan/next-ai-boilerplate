"use client";

import { ArrowLeftIcon, KeyRoundIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useInAdminShell } from "@/components/admin/admin-fallback";
import {
  type AdminPasskeyCheck,
  confirmAdminPasskey,
} from "@/components/admin/confirm-admin-passkey";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { PasswordDialog } from "@/components/settings/password-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/auth/action";
import { confirmAdminEnrolment } from "@/lib/auth/admin-verification-actions";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";
import { ADMIN_VERIFY_PATH } from "@/lib/auth/redirect";

/*
 * What an admin sees in place of the admin area until this session passes
 * a passkey check (every 15 minutes, `admin-status.ts`): the check itself,
 * or, without a passkey, adding the first one (after the password and the
 * two-factor code, `confirmAdminEnrolment`). Nothing else of the area.
 */

function AdminUnlockCard({
  title,
  children,
  testId,
}: {
  title: string;
  children: ReactNode;
  testId: string;
}) {
  // A client-side navigation keeps the layout it came from: the area's
  // shell, drawn while it was open. Load the page afresh, without it.
  const inShell = useInAdminShell();
  useEffect(() => {
    if (inShell) {
      window.location.reload();
    }
  }, [inShell]);
  if (inShell) {
    return null;
  }
  return (
    <main
      className="flex min-h-dvh flex-1 items-center justify-center px-4 py-10"
      data-testid={testId}
    >
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-3xl bg-surface p-6 shadow-surface sm:p-8">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-default text-foreground">
          <KeyRoundIcon aria-hidden className="size-6" />
        </span>
        <h1 className="text-balance font-semibold text-xl tracking-tight">
          {title}
        </h1>
        {children}
      </div>
    </main>
  );
}

function BackToChat({ label }: { label: string }) {
  return (
    <Link
      href="/"
      className={buttonVariants({
        variant: "tertiary",
        className: "w-full sm:w-fit",
      })}
    >
      <ArrowLeftIcon aria-hidden />
      {label}
    </Link>
  );
}

/**
 * The passkey check. On success, a full load of `next` (an admin page the
 * server checked, `adminReturnPath`): the area's shell is rebuilt from the
 * server, and the check leaves no history entry behind.
 */
export function AdminUnlock({
  next,
  check = confirmAdminPasskey,
}: {
  next: string;
  /** Stories pass a fake. */
  check?: () => Promise<AdminPasskeyCheck>;
}) {
  const t = useTranslations("admin.verify");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unlock() {
    setPending(true);
    setError(null);
    let result: AdminPasskeyCheck;
    try {
      result = await check();
    } catch {
      result = { status: "failed" };
    }
    if (result.status === "ok") {
      // Stays pending while the page loads.
      window.location.replace(next);
      return;
    }
    if (result.status === "failed") {
      setError(result.error ?? t("failed"));
    }
    setPending(false);
  }

  return (
    <AdminUnlockCard title={t("title")} testId="admin-unlock">
      {error ? <FormMessage>{error}</FormMessage> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <BackToChat label={t("back")} />
        <Button className="w-full sm:w-fit" disabled={pending} onClick={unlock}>
          {pending ? <Spinner /> : null}
          {t("use")}
        </Button>
      </div>
    </AdminUnlockCard>
  );
}

type Enrol = (input: {
  password: string;
  code: string;
}) => Promise<ActionResult>;
type AddPasskey = () => Promise<{
  error: { code?: string; status?: number; message?: string } | null;
}>;

/**
 * An admin without a passkey adds their first one here: the password and
 * the two-factor code, then the browser's prompt, then the check.
 */
export function AdminNeedsPasskey({
  next,
  email,
  enrol = confirmAdminEnrolment,
  addPasskey = () => authClient.passkey.addPasskey(),
}: {
  next: string;
  /** For password managers. */
  email?: string;
  /** Stories pass fakes. */
  enrol?: Enrol;
  addPasskey?: AddPasskey;
}) {
  const t = useTranslations("admin.needsPasskey");
  const tPassword = useTranslations("settings.passwordDialog");
  const describe = useDescribeAuthError();
  const codeId = useId();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [adding, setAdding] = useState(false);

  async function submit(password: string): Promise<SubmitResult> {
    const proved = await enrol({ password, code });
    if (!proved.ok) {
      return { ok: false, error: proved.error };
    }
    const { error } = await addPasskey();
    if (error) {
      return { ok: false, error: describe(error).error };
    }
    // Stays pending while the check loads.
    setAdding(true);
    window.location.replace(
      `${ADMIN_VERIFY_PATH}?next=${encodeURIComponent(next)}`,
    );
    return { ok: true };
  }

  return (
    <AdminUnlockCard title={t("title")} testId="admin-needs-passkey">
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <BackToChat label={t("back")} />
        <Button
          className="w-full sm:w-fit"
          disabled={adding}
          onClick={() => setOpen(true)}
        >
          {adding ? <Spinner /> : null}
          {t("add")}
        </Button>
      </div>
      <PasswordDialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) {
            setCode("");
          }
        }}
        email={email}
        title={t("add")}
        confirmLabel={t("continue")}
        ready={code.trim().length > 0}
        after={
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
        }
        onSubmit={submit}
      />
    </AdminUnlockCard>
  );
}

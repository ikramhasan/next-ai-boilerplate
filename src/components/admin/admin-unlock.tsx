"use client";

import { ArrowLeftIcon, KeyRoundIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import {
  type AdminPasskeyCheck,
  confirmAdminPasskey,
} from "@/components/admin/confirm-admin-passkey";
import { FormMessage } from "@/components/auth/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";

/*
 * What an admin sees in place of the admin area until this session passes
 * a passkey check (every 15 minutes, `admin-status.ts`): the check itself,
 * or, without a passkey, where to add one. Nothing else of the area.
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

/** An admin without a passkey: where to add one. */
export function AdminNeedsPasskey() {
  const t = useTranslations("admin.needsPasskey");
  return (
    <AdminUnlockCard title={t("title")} testId="admin-needs-passkey">
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <BackToChat label={t("back")} />
        <Link
          href="/settings/security"
          className={buttonVariants({ className: "w-full sm:w-fit" })}
        >
          {t("add")}
        </Link>
      </div>
    </AdminUnlockCard>
  );
}

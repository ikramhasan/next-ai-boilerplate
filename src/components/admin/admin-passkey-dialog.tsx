"use client";

import { KeyRoundIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { AdminPasskeyCheck } from "@/components/admin/confirm-admin-passkey";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";

/**
 * The passkey check when the admin area locked while a page stayed open
 * (`useAdminSudo`). The browser's prompt opens from the click on "Use
 * passkey", not after the action's round trip: Safari shows it only on a
 * fresh click.
 */
export function AdminPasskeyDialog({
  open,
  onOpenChange,
  onUnlocked,
  check,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnlocked: () => void;
  check: () => Promise<AdminPasskeyCheck>;
}) {
  const t = useTranslations("admin.verify");
  const tActions = useTranslations("common.actions");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const use = useRef<HTMLButtonElement>(null);

  function change(next: boolean) {
    if (pending) {
      return;
    }
    if (!next) {
      setError(null);
    }
    onOpenChange(next);
  }

  async function unlock() {
    setPending(true);
    setError(null);
    let result: AdminPasskeyCheck;
    try {
      result = await check();
    } catch {
      result = { status: "failed" };
    }
    setPending(false);
    if (result.status === "ok") {
      onUnlocked();
      return;
    }
    if (result.status === "failed") {
      setError(result.error ?? t("failed"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="sm:max-w-[400px]" initialFocus={use}>
        <DialogHeader>
          <DialogIcon>
            <KeyRoundIcon aria-hidden />
          </DialogIcon>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        {error ? (
          <DialogBody>
            <FormMessage>{error}</FormMessage>
          </DialogBody>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="tertiary"
            onClick={() => change(false)}
            disabled={pending}
          >
            {tActions("cancel")}
          </Button>
          <Button ref={use} type="button" onClick={unlock} disabled={pending}>
            {pending ? <Spinner /> : null}
            {t("use")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

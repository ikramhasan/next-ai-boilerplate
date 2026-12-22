"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { AdminPasskeyDialog } from "@/components/admin/admin-passkey-dialog";
import {
  type AdminPasskeyCheck,
  confirmAdminPasskey,
} from "@/components/admin/confirm-admin-passkey";
import { PasswordDialog } from "@/components/settings/password-dialog";
import type { ActionResult } from "@/lib/auth/action";
import { confirmPassword } from "@/lib/auth/actions";

/*
 * Every admin action needs the password confirmed in the last 10 minutes
 * ("sudo"). `runSudo(action)` sends the action; when the server answers
 * `code: "reauthenticate"` it asks for the password in the app's shared
 * password dialog (on top of whatever confirmation is open), confirms it
 * with `confirmPassword`, and sends the same action once more. Cancelling
 * the password resolves with `{ ok: false, cancelled: true }`.
 *
 * The admin area also needs a passkey check every 15 minutes: when one
 * ran out while the page stayed open (`code: "verify-admin"`), the
 * passkey dialog comes up first (its button opens the browser's prompt),
 * then the action is sent again.
 */

export type SudoResult<T> =
  ActionResult<T> | { ok: false; cancelled: true; error: string };

export type ConfirmPassword = (input: {
  password: string;
}) => Promise<ActionResult>;

export function useAdminSudo({
  email,
  confirm = confirmPassword,
  checkPasskey = confirmAdminPasskey,
}: {
  /** The admin's email, for password managers. */
  email?: string;
  /** Stories pass a fake. */
  confirm?: ConfirmPassword;
  /** Stories pass a fake. */
  checkPasskey?: () => Promise<AdminPasskeyCheck>;
} = {}) {
  const t = useTranslations("admin.sudo");
  const [open, setOpen] = useState<"password" | "passkey" | null>(null);
  const settle = useRef<((confirmed: boolean) => void) | null>(null);

  function finish(confirmed: boolean) {
    settle.current?.(confirmed);
    settle.current = null;
  }

  function ask(kind: "password" | "passkey"): Promise<boolean> {
    finish(false);
    setOpen(kind);
    return new Promise((resolve) => {
      settle.current = resolve;
    });
  }

  function close(next: boolean) {
    if (!next) {
      setOpen(null);
      finish(false);
    }
  }

  async function runSudo<T>(
    action: () => Promise<ActionResult<T>>,
  ): Promise<SudoResult<T>> {
    let result = await action();
    if (!result.ok && result.code === "verify-admin") {
      if (!(await ask("passkey"))) {
        return { ok: false, cancelled: true, error: t("cancelled") };
      }
      result = await action();
    }
    if (result.ok || result.code !== "reauthenticate") {
      return result;
    }
    if (!(await ask("password"))) {
      return { ok: false, cancelled: true, error: t("cancelled") };
    }
    return action();
  }

  const dialog = (
    <>
      <AdminPasskeyDialog
        open={open === "passkey"}
        onOpenChange={close}
        onUnlocked={() => {
          setOpen(null);
          finish(true);
        }}
        check={checkPasskey}
      />
      <PasswordDialog
        open={open === "password"}
        onOpenChange={close}
        email={email}
        title={t("title")}
        description={t("description")}
        confirmLabel={t("confirm")}
        onSubmit={async (password) => {
          const result = await confirm({ password });
          if (!result.ok) {
            return { ok: false, error: result.error };
          }
          finish(true);
          return { ok: true };
        }}
      />
    </>
  );

  return { runSudo, dialog };
}

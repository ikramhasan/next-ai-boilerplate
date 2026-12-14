"use client";

import { useRef, useState } from "react";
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
 */

export type SudoResult<T> =
  | ActionResult<T>
  | { ok: false; cancelled: true; error: string };

export type ConfirmPassword = (input: {
  password: string;
}) => Promise<ActionResult>;

export function useAdminSudo({
  email,
  confirm = confirmPassword,
}: {
  /** The admin's email, for password managers. */
  email?: string;
  /** Stories pass a fake. */
  confirm?: ConfirmPassword;
} = {}) {
  const [open, setOpen] = useState(false);
  const settle = useRef<((confirmed: boolean) => void) | null>(null);

  function finish(confirmed: boolean) {
    settle.current?.(confirmed);
    settle.current = null;
  }

  function askForPassword(): Promise<boolean> {
    finish(false);
    setOpen(true);
    return new Promise((resolve) => {
      settle.current = resolve;
    });
  }

  async function runSudo<T>(
    action: () => Promise<ActionResult<T>>,
  ): Promise<SudoResult<T>> {
    const first = await action();
    if (first.ok || first.code !== "reauthenticate") {
      return first;
    }
    if (!(await askForPassword())) {
      return { ok: false, cancelled: true, error: "Cancelled." };
    }
    return action();
  }

  const dialog = (
    <PasswordDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          finish(false);
        }
      }}
      email={email}
      title="Confirm it's you"
      description="Admin changes need your password. You won't be asked again for 10 minutes."
      confirmLabel="Confirm"
      onSubmit={async (password) => {
        const result = await confirm({ password });
        if (!result.ok) {
          return { ok: false, error: result.error };
        }
        finish(true);
        return { ok: true };
      }}
    />
  );

  return { runSudo, dialog };
}

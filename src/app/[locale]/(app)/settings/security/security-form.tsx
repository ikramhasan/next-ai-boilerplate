"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SubmitResult } from "@/components/auth/form-parts";
import { REAUTH_FIELD } from "@/components/settings/passkeys-section";
import {
  SecurityView,
  type SecurityViewProps,
} from "@/components/settings/security-view";
import {
  confirmPassword,
  revokeOtherSessions,
  revokeSession,
} from "@/lib/auth/actions";
import { authClient } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";
import {
  disableTwoFactorAction,
  regenerateBackupCodesAction,
} from "@/lib/auth/two-factor-actions";

type Props = Pick<
  SecurityViewProps,
  "email" | "twoFactorEnabled" | "passkeys" | "sessions"
> & {
  /** For admin accounts: why a passkey change was refused, in words. */
  adminPasskeyRule?: string;
};

export function SecurityForm({ adminPasskeyRule, ...props }: Props) {
  const t = useTranslations("settings.reauth");
  const tAuth = useTranslations("auth.errors");
  const router = useRouter();
  const failure = (error: {
    code?: string;
    status?: number;
    message?: string;
  }): SubmitResult => {
    if (error.code === "SESSION_NOT_FRESH") {
      return { ok: false, error: t("needed"), field: REAUTH_FIELD };
    }
    if (error.code === "ADMIN_PASSKEY_RULE" && adminPasskeyRule) {
      return { ok: false, error: adminPasskeyRule };
    }
    return { ok: false, ...describeAuthError(error, tAuth) };
  };
  const done = (): SubmitResult => {
    router.refresh();
    return { ok: true };
  };

  return (
    <SecurityView
      {...props}
      onChangePassword={async ({ currentPassword, newPassword }) => {
        const { error } = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
        if (error) {
          const described = describeAuthError(error, tAuth);
          return {
            ok: false,
            ...described,
            field:
              error.code === "INVALID_PASSWORD"
                ? "currentPassword"
                : described.field,
          };
        }
        return done();
      }}
      twoFactor={{
        onEnable: async (password) => {
          const { data, error } = await authClient.twoFactor.enable({
            password,
          });
          if (error || !data || !("totpURI" in data)) {
            return { ok: false, ...describeAuthError(error ?? null, tAuth) };
          }
          return {
            ok: true,
            totpURI: data.totpURI,
            backupCodes: data.backupCodes,
          };
        },
        onVerify: async (code) => {
          const { error } = await authClient.twoFactor.verifyTotp({ code });
          return error ? failure(error) : done();
        },
        onDisable: async (password, code) => {
          const result = await disableTwoFactorAction({ password, code });
          return result.ok ? done() : { ok: false, error: result.error };
        },
        onRegenerateBackupCodes: async (password, code) => {
          const result = await regenerateBackupCodesAction({ password, code });
          return result.ok
            ? { ok: true, backupCodes: result.data.backupCodes }
            : { ok: false, error: result.error };
        },
      }}
      onAddPasskey={async () => {
        const { error } = await authClient.passkey.addPasskey();
        return error ? failure(error) : done();
      }}
      onDeletePasskey={async (id) => {
        const { error } = await authClient.passkey.deletePasskey({ id });
        return error ? failure(error) : done();
      }}
      onConfirmPassword={async (password) => {
        const result = await confirmPassword({ password });
        return result.ok ? { ok: true } : { ok: false, error: result.error };
      }}
      onRevokeSession={async (sessionId) => {
        const result = await revokeSession({ sessionId });
        return result.ok ? done() : { ok: false, error: result.error };
      }}
      onRevokeOtherSessions={async () => {
        const result = await revokeOtherSessions({});
        return result.ok ? done() : { ok: false, error: result.error };
      }}
    />
  );
}

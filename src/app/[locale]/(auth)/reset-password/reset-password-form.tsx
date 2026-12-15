"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ResetPasswordView } from "@/components/auth/reset-password-view";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export function ResetPasswordForm() {
  const params = useSearchParams();
  const t = useTranslations("auth.resetPassword");
  const describeAuthError = useDescribeAuthError();
  const raw = params.get("token");
  const token = raw && TOKEN_PATTERN.test(raw) ? raw : null;

  return (
    <ResetPasswordView
      hasToken={token !== null && !params.get("error")}
      onSubmit={async (newPassword) => {
        if (!token) {
          return { ok: false, error: t("linkBroken") };
        }
        const { error } = await authClient.resetPassword({
          newPassword,
          token,
        });
        if (error) {
          return { ok: false, ...describeAuthError(error) };
        }
        // Drop the spent token from history before leaving.
        window.history.replaceState(null, "", "/reset-password");
        window.location.assign("/sign-in?reason=reset");
        return { ok: true };
      }}
    />
  );
}

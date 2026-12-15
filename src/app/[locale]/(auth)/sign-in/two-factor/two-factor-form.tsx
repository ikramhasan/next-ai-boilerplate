"use client";

import { useSearchParams } from "next/navigation";
import { TwoFactorView } from "@/components/auth/two-factor-view";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";

export function TwoFactorForm() {
  const params = useSearchParams();
  const next = safeRedirectPath(params.get("next"));
  const describeAuthError = useDescribeAuthError();

  return (
    <TwoFactorView
      signInHref={withReturnPath(
        "/sign-in",
        returnPathFrom(params.get("next")),
      )}
      onVerifyTotp={async (code) => {
        const { error } = await authClient.twoFactor.verifyTotp({ code });
        if (error) {
          return { ok: false, ...describeAuthError(error) };
        }
        window.location.assign(next);
        return { ok: true };
      }}
      onVerifyBackupCode={async (code) => {
        const { error } = await authClient.twoFactor.verifyBackupCode({ code });
        if (error) {
          return { ok: false, ...describeAuthError(error) };
        }
        window.location.assign(next);
        return { ok: true };
      }}
    />
  );
}

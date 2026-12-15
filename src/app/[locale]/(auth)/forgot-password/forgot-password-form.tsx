"use client";

import { useTranslations } from "next-intl";
import { ForgotPasswordView } from "@/components/auth/forgot-password-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";

export function ForgotPasswordForm() {
  const captcha = useCaptcha();
  const t = useTranslations("auth.errors");
  const describeAuthError = useDescribeAuthError();
  return (
    <ForgotPasswordView
      captcha={captcha.widget}
      onSubmit={async (email) => {
        if (!captcha.token) {
          return { ok: false, error: t("captchaMissing") };
        }
        const { error } = await authClient.requestPasswordReset(
          { email },
          { headers: { "x-captcha-response": captcha.token } },
        );
        captcha.reset();
        return error
          ? { ok: false, ...describeAuthError(error) }
          : { ok: true };
      }}
    />
  );
}

"use client";

import { ForgotPasswordView } from "@/components/auth/forgot-password-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { authClient } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";

export function ForgotPasswordForm() {
  const captcha = useCaptcha();
  return (
    <ForgotPasswordView
      captcha={captcha.widget}
      onSubmit={async (email) => {
        if (!captcha.token) {
          return { ok: false, error: "Complete the human check first." };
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

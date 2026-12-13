"use client";

import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { CheckEmailView } from "@/components/auth/check-email-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { authClient } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";
import { readPendingEmail } from "@/lib/auth/pending-email";

const noSubscribe = () => () => undefined;

export function CheckEmailForm() {
  const params = useSearchParams();
  const captcha = useCaptcha();
  const email = useSyncExternalStore(noSubscribe, readPendingEmail, () => null);

  return (
    <CheckEmailView
      // Remount once the stored address is known on the client.
      key={email ?? "unknown"}
      email={email}
      reason={params.get("reason") === "unverified" ? "unverified" : "sign-up"}
      captcha={captcha.widget}
      onResend={async (address) => {
        if (!captcha.token) {
          return { ok: false, error: "Complete the human check first." };
        }
        const { error } = await authClient.sendVerificationEmail(
          { email: address, callbackURL: "/verify-email" },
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

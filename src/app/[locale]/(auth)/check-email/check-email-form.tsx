"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { CheckEmailView } from "@/components/auth/check-email-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";
import { readPendingEmail } from "@/lib/auth/pending-email";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";

const noSubscribe = () => () => undefined;

export function CheckEmailForm() {
  const params = useSearchParams();
  // Kept for the re-sent link, so it comes back to the return path too.
  const returnPath = returnPathFrom(params.get("next"));
  const captcha = useCaptcha();
  const t = useTranslations("auth.errors");
  const describeAuthError = useDescribeAuthError();
  const email = useSyncExternalStore(noSubscribe, readPendingEmail, () => null);

  return (
    <CheckEmailView
      // Remount once the stored address is known on the client.
      key={email ?? "unknown"}
      email={email}
      reason={params.get("reason") === "unverified" ? "unverified" : "sign-up"}
      captcha={captcha.widget}
      signInHref={withReturnPath("/sign-in", returnPath)}
      onResend={async (address) => {
        if (!captcha.token) {
          return { ok: false, error: t("captchaMissing") };
        }
        const { error } = await authClient.sendVerificationEmail(
          returnPath
            ? { email: address, callbackURL: returnPath }
            : { email: address },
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

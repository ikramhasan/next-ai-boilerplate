"use client";

import { useTranslations } from "next-intl";
import { useCaptcha } from "@/components/auth/turnstile";
import { WaitlistView } from "@/components/auth/waitlist-view";
import type { AppHref } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";

/** `/api/waitlist`'s error codes, in this page's words. */
const ERROR_KEYS = {
  invalid_email: { key: "errors.invalidEmail", field: "email" },
  disposable_email: { key: "errors.disposableEmail", field: "email" },
  captcha_missing: { key: "errors.captchaMissing", field: "captcha" },
  captcha_failed: { key: "errors.captchaFailed", field: "captcha" },
  rate_limited: { key: "waitlist.rateLimited", field: undefined },
} as const;

export function WaitlistForm({ signInHref }: { signInHref: AppHref }) {
  const router = useAppRouter();
  const captcha = useCaptcha();
  const t = useTranslations("auth");
  return (
    <WaitlistView
      captcha={captcha.widget}
      signInHref={signInHref}
      onSubmit={async (email) => {
        if (!captcha.token) {
          return {
            ok: false,
            error: t("errors.captchaMissing"),
            field: "captcha",
          };
        }
        let response: Response;
        try {
          response = await fetch("/api/waitlist", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, captcha: captcha.token }),
          });
        } catch {
          captcha.reset();
          return { ok: false, error: t("common.networkError") };
        }
        captcha.reset();
        if (response.ok) {
          return { ok: true };
        }
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        if (body?.error === "signups_open") {
          // Opened meanwhile: the page shows the sign-up form.
          router.refresh();
          return { ok: false, error: t("common.genericError") };
        }
        const known =
          body?.error && body.error in ERROR_KEYS
            ? ERROR_KEYS[body.error as keyof typeof ERROR_KEYS]
            : null;
        return known
          ? { ok: false, error: t(known.key), field: known.field }
          : { ok: false, error: t("common.genericError") };
      }}
    />
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { SignUpView } from "@/components/auth/sign-up-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { useAppRouter } from "@/i18n/use-app-router";
import { rememberPendingEmail } from "@/lib/auth/pending-email";
import {
  isSharedChatReturn,
  returnPathFrom,
  withReturnPath,
} from "@/lib/auth/return-path";

export function SignUpForm({
  invitedEmail,
}: {
  /** From a valid invitation link: the address the account must use. */
  invitedEmail?: string;
} = {}) {
  const router = useAppRouter();
  const params = useSearchParams();
  // Where to land after confirming the email and signing in. The server
  // validates it again; it only travels on in the verification link.
  const returnPath = returnPathFrom(params.get("next"));
  const captcha = useCaptcha();
  const t = useTranslations("auth");

  return (
    <SignUpView
      captcha={captcha.widget}
      defaultValues={invitedEmail ? { email: invitedEmail } : undefined}
      emailLocked={Boolean(invitedEmail)}
      signInHref={withReturnPath("/sign-in", returnPath)}
      notice={
        isSharedChatReturn(returnPath)
          ? t("signUp.notices.sharedChat")
          : undefined
      }
      onSubmit={async ({ name, email, password, photo }) => {
        if (!captcha.token) {
          return {
            ok: false,
            error: t("errors.captchaMissing"),
            field: "captcha",
          };
        }
        const form = new FormData();
        form.set("name", name);
        form.set("email", email);
        form.set("password", password);
        form.set("captcha", captcha.token);
        if (returnPath) {
          form.set("next", returnPath);
        }
        if (photo) {
          form.set("photo", photo);
        }
        let response: Response;
        try {
          response = await fetch("/api/sign-up", {
            method: "POST",
            body: form,
          });
        } catch {
          captcha.reset();
          return { ok: false, error: t("common.networkError") };
        }
        captcha.reset();
        if (response.ok) {
          rememberPendingEmail(email);
          router.push(withReturnPath("/check-email", returnPath));
          return { ok: true };
        }
        // `message` is in this page's language: the route answers in the
        // language of the request (`localeOfRequest`), the same as the page.
        const body = (await response.json().catch(() => null)) as {
          message?: string;
          field?: string;
        } | null;
        return {
          ok: false,
          error: body?.message ?? t("common.genericError"),
          field: body?.field ?? undefined,
        };
      }}
    />
  );
}

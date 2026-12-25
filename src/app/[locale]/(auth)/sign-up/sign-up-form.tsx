"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { SignUpView } from "@/components/auth/sign-up-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { useAppRouter } from "@/i18n/use-app-router";
import { rememberPendingEmail } from "@/lib/auth/pending-email";
import {
  isGiftReturn,
  isSharedChatReturn,
  returnPathFrom,
  withReturnPath,
} from "@/lib/auth/return-path";

/** Shown above the form for someone who came from a link. */
function arrivalNotice(
  returnPath: string | null,
  t: ReturnType<typeof useTranslations<"auth">>,
): string | undefined {
  if (isSharedChatReturn(returnPath)) {
    return t("signUp.notices.sharedChat");
  }
  return isGiftReturn(returnPath) ? t("signUp.notices.gift") : undefined;
}

export function SignUpForm({
  invitedEmail,
  referrerName,
  askForCode = false,
}: {
  /** From a valid invitation link: the address the account must use. */
  invitedEmail?: string;
  /** Whose invite link this browser opened. */
  referrerName?: string;
  /** Offer a field for an invite code. */
  askForCode?: boolean;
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
      notice={arrivalNotice(returnPath, t)}
      referrerName={referrerName}
      askForCode={askForCode}
      onSubmit={async ({ name, email, password, photo, code }) => {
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
        if (code) {
          form.set("code", code);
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

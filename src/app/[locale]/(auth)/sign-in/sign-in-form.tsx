"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type SignInMethod, SignInView } from "@/components/auth/sign-in-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { useAppRouter } from "@/i18n/use-app-router";
import { authClient } from "@/lib/auth/client";
import { useDescribeAuthError } from "@/lib/auth/errors";
import {
  forgetPendingEmail,
  rememberPendingEmail,
} from "@/lib/auth/pending-email";
import { safeRedirectPath } from "@/lib/auth/redirect";
import {
  isGiftReturn,
  isSharedChatReturn,
  returnPathFrom,
  withReturnPath,
} from "@/lib/auth/return-path";

const METHODS = new Set<SignInMethod>(["email", "passkey", "google"]);

function readLastMethod(): SignInMethod | null {
  const value = authClient.getLastUsedLoginMethod();
  return value && METHODS.has(value as SignInMethod)
    ? (value as SignInMethod)
    : null;
}

const noSubscribe = () => () => undefined;

/** Shown above the form on arrival: after a reset, or from a shared link. */
function arrivalNotice(
  reason: string | null,
  returnPath: string | null,
  t: ReturnType<typeof useTranslations<"auth">>,
): string | undefined {
  if (reason === "reset") {
    return t("signIn.notices.reset");
  }
  if (isSharedChatReturn(returnPath)) {
    return t("signIn.notices.sharedChat");
  }
  return isGiftReturn(returnPath) ? t("signIn.notices.gift") : undefined;
}

/** A full navigation, so no signed-out client cache survives sign-in. */
function goTo(path: string) {
  forgetPendingEmail();
  window.location.assign(path);
}

export function SignInForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useAppRouter();
  const params = useSearchParams();
  const next = safeRedirectPath(params.get("next"));
  // The same value, as carried on to sign-up and the verification email.
  const returnPath = returnPathFrom(params.get("next"));
  const captcha = useCaptcha();
  const t = useTranslations("auth");
  const describeAuthError = useDescribeAuthError();
  const lastMethod = useSyncExternalStore(
    noSubscribe,
    readLastMethod,
    () => null,
  );

  // Passkey autofill (conditional UI): offer saved passkeys in the email
  // field's autofill menu without a click.
  const autofill = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    autofill.current = controller;
    void (async () => {
      if (
        typeof PublicKeyCredential === "undefined" ||
        !(await PublicKeyCredential.isConditionalMediationAvailable?.())
      ) {
        return;
      }
      const result = await authClient.signIn.passkey({
        autoFill: true,
        fetchOptions: { signal: controller.signal },
      });
      if (!(controller.signal.aborted || result.error)) {
        goTo(next);
      }
    })().catch(() => undefined);
    return () => controller.abort();
  }, [next]);

  // A Google sign-in that was refused (`errorCallbackURL` below).
  const refused = params.get("error");

  return (
    <SignInView
      defaultError={
        refused ? describeAuthError({ code: refused }).error : undefined
      }
      lastMethod={lastMethod}
      googleEnabled={googleEnabled}
      captcha={captcha.widget}
      signUpHref={withReturnPath("/sign-up", returnPath)}
      notice={arrivalNotice(params.get("reason"), returnPath, t)}
      onPasswordSignIn={async ({ email, password }) => {
        if (!captcha.token) {
          return {
            ok: false,
            error: t("errors.captchaMissing"),
            field: "captcha",
          };
        }
        const { data, error } = await authClient.signIn.email(
          // `callbackURL` only matters to an unconfirmed account: Better Auth
          // re-sends the link with it (`sendOnSignIn`), so the new link comes
          // back to the return path too.
          returnPath
            ? { email, password, callbackURL: returnPath }
            : { email, password },
          { headers: { "x-captcha-response": captcha.token } },
        );
        captcha.reset();
        if (error) {
          if (error.code === "EMAIL_NOT_VERIFIED") {
            rememberPendingEmail(email);
            router.push(
              withReturnPath("/check-email?reason=unverified", returnPath),
            );
            return { ok: true };
          }
          return { ok: false, ...describeAuthError(error) };
        }
        if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
          router.push(
            next === "/"
              ? "/sign-in/two-factor"
              : `/sign-in/two-factor?next=${encodeURIComponent(next)}`,
          );
          return { ok: true };
        }
        goTo(next);
        return { ok: true };
      }}
      onPasskeySignIn={async () => {
        // The autofill flow above may still be fetching its challenge. Each
        // challenge request replaces the one the server remembers, so a late
        // autofill response would invalidate the button's challenge and the
        // sign-in would fail. Cancel it before starting this one.
        autofill.current?.abort();
        const { error } = await authClient.signIn.passkey();
        if (error) {
          return { ok: false, ...describeAuthError(error) };
        }
        goTo(next);
        return { ok: true };
      }}
      onGoogleSignIn={async () => {
        const { error } = await authClient.signIn.social({
          provider: "google",
          callbackURL: next,
          // Refusals come back here as `?error=<code>`, not to Better
          // Auth's own error page.
          errorCallbackURL: withReturnPath("/sign-in", returnPath),
        });
        return error
          ? { ok: false, ...describeAuthError(error) }
          : { ok: true };
      }}
    />
  );
}

"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type SignInMethod, SignInView } from "@/components/auth/sign-in-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { authClient } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";
import { rememberPendingEmail } from "@/lib/auth/pending-email";
import { safeRedirectPath } from "@/lib/auth/redirect";

const METHODS = new Set<SignInMethod>(["email", "passkey", "google"]);

function readLastMethod(): SignInMethod | null {
  const value = authClient.getLastUsedLoginMethod();
  return value && METHODS.has(value as SignInMethod)
    ? (value as SignInMethod)
    : null;
}

const noSubscribe = () => () => undefined;

/** A full navigation, so no signed-out client cache survives sign-in. */
function goTo(path: string) {
  window.location.assign(path);
}

export function SignInForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeRedirectPath(params.get("next"));
  const captcha = useCaptcha();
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

  return (
    <SignInView
      lastMethod={lastMethod}
      googleEnabled={googleEnabled}
      captcha={captcha.widget}
      notice={
        params.get("reason") === "reset"
          ? "Your password was reset. Sign in with the new one."
          : undefined
      }
      onPasswordSignIn={async ({ email, password }) => {
        if (!captcha.token) {
          return {
            ok: false,
            error: "Complete the human check first.",
            field: "captcha",
          };
        }
        const { data, error } = await authClient.signIn.email(
          { email, password },
          { headers: { "x-captcha-response": captcha.token } },
        );
        captcha.reset();
        if (error) {
          if (error.code === "EMAIL_NOT_VERIFIED") {
            rememberPendingEmail(email);
            router.push("/check-email?reason=unverified");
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
        });
        return error
          ? { ok: false, ...describeAuthError(error) }
          : { ok: true };
      }}
    />
  );
}

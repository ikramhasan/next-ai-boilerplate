"use client";

import { useRouter } from "next/navigation";
import { SignUpView } from "@/components/auth/sign-up-view";
import { useCaptcha } from "@/components/auth/turnstile";
import { rememberPendingEmail } from "@/lib/auth/pending-email";

export function SignUpForm() {
  const router = useRouter();
  const captcha = useCaptcha();

  return (
    <SignUpView
      captcha={captcha.widget}
      onSubmit={async ({ name, email, password, photo }) => {
        if (!captcha.token) {
          return {
            ok: false,
            error: "Complete the human check first.",
            field: "captcha",
          };
        }
        const form = new FormData();
        form.set("name", name);
        form.set("email", email);
        form.set("password", password);
        form.set("captcha", captcha.token);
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
          return { ok: false, error: "Check your connection and try again." };
        }
        captcha.reset();
        if (response.ok) {
          rememberPendingEmail(email);
          router.push("/check-email");
          return { ok: true };
        }
        const body = (await response.json().catch(() => null)) as {
          message?: string;
          field?: string;
        } | null;
        return {
          ok: false,
          error: body?.message ?? "Something went wrong. Try again.",
          field: body?.field ?? undefined,
        };
      }}
    />
  );
}

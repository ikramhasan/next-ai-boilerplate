"use client";

import { useTranslations } from "next-intl";
import { SignInAlertView } from "@/components/auth/sign-in-alert-view";
import { useAppRouter } from "@/i18n/use-app-router";
import type { SignInAlert } from "@/lib/auth/sign-in-alert-types";

export function SignInAlertForm({
  alert,
  token,
}: {
  alert: SignInAlert;
  token: string;
}) {
  const t = useTranslations("auth.signInAlert");
  const router = useAppRouter();
  return (
    <SignInAlertView
      alert={alert}
      onSignOut={async () => {
        const response = await fetch("/api/sign-in-alert", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        }).catch(() => null);
        // 404: the link ran out while the page was open; the page says so.
        if (!(response && (response.ok || response.status === 404))) {
          return { ok: false, error: t("failed") };
        }
        router.refresh();
        return { ok: true };
      }}
    />
  );
}

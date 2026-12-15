"use client";

import { MailIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { FormMessage, type SubmitResult } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { AppHref } from "@/i18n/navigation";

const COOLDOWN_SECONDS = 60;
/** How long a confirmation link works (`VERIFY_EMAIL_TTL` in auth.ts). */
const LINK_MINUTES = 60;

export type CheckEmailViewProps = {
  /** The address we sent to, if this tab knows it. */
  email: string | null;
  /** "unverified": arrived from a sign-in on an unconfirmed account. */
  reason?: "sign-up" | "unverified";
  captcha: ReactNode;
  /** The "Back to sign in" link (carries the return path). */
  signInHref?: AppHref;
  defaultCooldown?: number;
  onResend: (email: string) => Promise<SubmitResult>;
};

export function CheckEmailView({
  email,
  reason = "sign-up",
  captcha,
  signInHref = "/sign-in",
  defaultCooldown = 0,
  onResend,
}: CheckEmailViewProps) {
  const t = useTranslations("auth.checkEmail");
  const tCommon = useTranslations("auth.common");
  const [address, setAddress] = useState(email ?? "");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(defaultCooldown);
  const [message, setMessage] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      const result = await onResend(address.trim());
      if (result.ok) {
        setCooldown(COOLDOWN_SECONDS);
        setMessage({
          tone: "success",
          text: t("resent"),
        });
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: tCommon("genericError") });
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard
      title={t("title")}
      description={
        reason === "unverified"
          ? t("descriptionUnverified")
          : t("descriptionSignUp", { minutes: LINK_MINUTES })
      }
      footer={<AuthLink href={signInHref}>{tCommon("backToSignIn")}</AuthLink>}
    >
      <div className="flex items-center gap-3 rounded-2xl bg-surface-secondary p-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-default">
          <MailIcon aria-hidden className="size-5" />
        </span>
        <p className="min-w-0 text-pretty text-sm">
          {email
            ? tCommon.rich("sentTo", {
                email,
                strong: (chunks) => (
                  <span className="break-all font-medium">{chunks}</span>
                ),
              })
            : t("openHint")}
        </p>
      </div>
      {message ? (
        <FormMessage tone={message.tone}>{message.text}</FormMessage>
      ) : null}
      <form className="flex flex-col gap-4" onSubmit={resend} noValidate>
        {email ? null : (
          <Field>
            <FieldLabel htmlFor="check-email-address">
              {tCommon("email")}
            </FieldLabel>
            <Input
              id="check-email-address"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </Field>
        )}
        {captcha}
        <Button
          type="submit"
          variant="secondary"
          className="w-full"
          disabled={pending || cooldown > 0 || address.trim() === ""}
        >
          {pending ? <Spinner /> : null}
          {cooldown > 0 ? (
            <span className="tabular-nums">
              {t("resendIn", { seconds: cooldown })}
            </span>
          ) : (
            t("resend")
          )}
        </Button>
      </form>
    </AuthCard>
  );
}

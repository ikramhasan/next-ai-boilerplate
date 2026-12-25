"use client";

import { CheckIcon, GiftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/auth/action";
import { formatCredits } from "@/lib/credits/format";
import type { GiftPreview } from "@/lib/gifts/store";

function Mark({ done = false }: { done?: boolean }) {
  const Icon = done ? CheckIcon : GiftIcon;
  return (
    <span
      className={
        done
          ? "flex size-12 items-center justify-center rounded-full bg-success-soft text-success-soft-foreground"
          : "flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground"
      }
    >
      <Icon aria-hidden className="size-6" />
    </span>
  );
}

function LinkButton({
  href,
  children,
}: {
  href: AppHref;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonVariants({ className: "w-full" })}>
      {children}
    </Link>
  );
}

/**
 * A gift link opened (`/redeem/<code>`): what it is worth, and one button.
 * A visitor makes an account first and comes back here; nothing is added
 * before the button is pressed, since links are also opened by previews.
 */
export function GiftView({
  gift,
  signedIn,
  signUpHref,
  signInHref,
  onRedeem,
}: {
  gift: GiftPreview;
  signedIn: boolean;
  signUpHref: AppHref;
  signInHref: AppHref;
  onRedeem: () => Promise<ActionResult<{ creditMicros: number }>>;
}) {
  const t = useTranslations("gifts");
  const generic = useTranslations("errors")("generic");
  const locale = useLocale();
  const [added, setAdded] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function redeem() {
    setPending(true);
    setError(null);
    const result = await onRedeem().catch(() => ({
      ok: false as const,
      error: generic,
    }));
    setPending(false);
    if (result.ok) {
      setAdded(result.data.creditMicros);
    } else {
      setError(result.error);
    }
  }

  const footer = signedIn
    ? undefined
    : t.rich("footer", {
        link: (chunks) => <AuthLink href={signInHref}>{chunks}</AuthLink>,
      });

  if (added !== null) {
    return (
      <AuthCard
        icon={<Mark done />}
        title={
          // The button that had the focus is gone: the outcome takes it, and
          // is read out.
          <h1
            ref={(heading) => heading?.focus()}
            tabIndex={-1}
            className="outline-none"
          >
            {t("added", { amount: formatCredits(added, locale) })}
          </h1>
        }
      >
        <LinkButton href="/">{t("start")}</LinkButton>
      </AuthCard>
    );
  }
  if (!gift.ok) {
    return (
      <AuthCard
        icon={<Mark />}
        title={t(`refused.${gift.reason}`)}
        description={
          gift.reason === "unusable" ? t("refused.unusableWhy") : undefined
        }
        footer={footer}
      >
        <LinkButton href={signedIn ? "/" : "/sign-up"}>
          {signedIn ? t("open") : t("signUp")}
        </LinkButton>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      icon={<Mark />}
      title={t("title", { amount: formatCredits(gift.creditMicros, locale) })}
      footer={footer}
    >
      {signedIn ? (
        <>
          <Button className="w-full" disabled={pending} onClick={redeem}>
            {pending ? <Spinner /> : null}
            {t("add")}
          </Button>
          {error ? (
            <FieldError className="text-center">{error}</FieldError>
          ) : null}
        </>
      ) : (
        <LinkButton href={signUpHref}>{t("signUp")}</LinkButton>
      )}
    </AuthCard>
  );
}

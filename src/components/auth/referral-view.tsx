import { GiftIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { formatCredits } from "@/lib/credits/format";

/** An invite link opened: who it is from, what it is worth, one button. */
export function ReferralView({
  name,
  creditMicros,
  signedIn = false,
}: {
  /** The inviter's first name; empty when it cannot be shown. */
  name: string;
  creditMicros: number;
  signedIn?: boolean;
}) {
  const t = useTranslations("auth.referral");
  const locale = useLocale();
  return (
    <AuthCard
      icon={
        <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground">
          <GiftIcon aria-hidden className="size-6" />
        </span>
      }
      title={
        <h1 className="[overflow-wrap:anywhere]">
          {t("title", { name: name || t("friend") })}
        </h1>
      }
      description={
        creditMicros > 0
          ? t("offer", { amount: formatCredits(creditMicros, locale) })
          : undefined
      }
      footer={
        signedIn
          ? undefined
          : t.rich("footer", {
              link: (chunks) => <AuthLink href="/sign-in">{chunks}</AuthLink>,
            })
      }
    >
      <Link
        href={signedIn ? "/" : "/sign-up"}
        className={buttonVariants({ className: "w-full" })}
      >
        {signedIn ? t("open") : t("submit")}
      </Link>
    </AuthCard>
  );
}

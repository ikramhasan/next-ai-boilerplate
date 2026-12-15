import { UserXIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";
import { type AppHref, Link } from "@/i18n/navigation";

/**
 * The sign-up page while an admin has closed sign-ups: no form to fill in
 * for nothing, just what is going on and the way in for people who
 * already have an account. (The server refuses sign-ups either way.)
 */
export function SignupsClosedView({
  signInHref = "/sign-in",
}: {
  /** The sign-in links (carry the return path). */
  signInHref?: AppHref;
}) {
  const t = useTranslations("auth.signupsClosed");
  const tSignUp = useTranslations("auth.signUp");
  return (
    <AuthCard
      title={t("title")}
      footer={tSignUp.rich("footer", {
        link: (chunks) => <AuthLink href={signInHref}>{chunks}</AuthLink>,
      })}
    >
      <div className="flex flex-col gap-4" data-testid="signups-closed">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-warning-soft text-warning-soft-foreground">
          <UserXIcon aria-hidden className="size-5" />
        </span>
        <p className="text-pretty text-muted-foreground text-sm">{t("body")}</p>
        <Link
          href={signInHref}
          className={buttonVariants({ className: "w-full" })}
        >
          {t("signIn")}
        </Link>
      </div>
    </AuthCard>
  );
}

import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { AuthCard } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { withReturnPath } from "@/lib/auth/return-path";

export type VerifyEmailStatus = "verified" | "expired" | "invalid";

/** How long a confirmation link works (`VERIFY_EMAIL_TTL` in auth.ts). */
const LINK_MINUTES = 60;

const HREF: Record<VerifyEmailStatus, "/sign-in" | "/check-email"> = {
  verified: "/sign-in",
  expired: "/check-email",
  invalid: "/check-email",
};

export function VerifyEmailView({
  status,
  returnPath = null,
}: {
  status: VerifyEmailStatus;
  /** Where the visitor was headed before signing up; travels on in `next`. */
  returnPath?: string | null;
}) {
  const t = useTranslations("auth.verifyEmail");
  const ok = status === "verified";
  return (
    <AuthCard
      title={t(`${status}.title`)}
      description={t(`${status}.description`, { minutes: LINK_MINUTES })}
    >
      <div className="flex justify-center py-2">
        <span
          className={
            ok
              ? "flex size-12 items-center justify-center rounded-full bg-success-soft text-success-soft-foreground"
              : "flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger-soft-foreground"
          }
        >
          {ok ? (
            <CircleCheckIcon aria-hidden className="size-6" />
          ) : (
            <CircleAlertIcon aria-hidden className="size-6" />
          )}
        </span>
      </div>
      <Link
        href={withReturnPath(HREF[status], returnPath)}
        className={buttonVariants({ className: "w-full" })}
      >
        {t(`${status}.action`)}
      </Link>
    </AuthCard>
  );
}

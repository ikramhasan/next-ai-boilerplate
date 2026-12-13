import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";

export type VerifyEmailStatus = "verified" | "expired" | "invalid";

const COPY: Record<
  VerifyEmailStatus,
  {
    title: string;
    description: string;
    action: string;
    href: "/sign-in" | "/check-email";
  }
> = {
  verified: {
    title: "Email confirmed",
    description: "Your account is ready. Sign in to get started.",
    action: "Sign in",
    href: "/sign-in",
  },
  expired: {
    title: "This link has expired",
    description:
      "Confirmation links work for 60 minutes. Request a new one and use it soon.",
    action: "Send a new link",
    href: "/check-email",
  },
  invalid: {
    title: "This link does not work",
    description:
      "It may have been copied incompletely or already replaced. Request a new one.",
    action: "Send a new link",
    href: "/check-email",
  },
};

export function VerifyEmailView({ status }: { status: VerifyEmailStatus }) {
  const copy = COPY[status];
  const ok = status === "verified";
  return (
    <AuthCard title={copy.title} description={copy.description}>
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
        href={copy.href}
        className={buttonVariants({ className: "w-full" })}
      >
        {copy.action}
      </Link>
    </AuthCard>
  );
}

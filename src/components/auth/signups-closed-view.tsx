import { UserXIcon } from "lucide-react";
import Link from "next/link";
import { AuthCard, AuthLink } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";

/**
 * The sign-up page while an admin has closed sign-ups: no form to fill in
 * for nothing, just what is going on and the way in for people who
 * already have an account. (The server refuses sign-ups either way.)
 */
export function SignupsClosedView() {
  return (
    <AuthCard
      title="Sign-ups are closed"
      footer={
        <>
          Already have an account? <AuthLink href="/sign-in">Sign in</AuthLink>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="signups-closed">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-warning-soft text-warning-soft-foreground">
          <UserXIcon aria-hidden className="size-5" />
        </span>
        <p className="text-pretty text-muted-foreground text-sm">
          New accounts can&rsquo;t be created right now. Please try again later.
          If you already have an account, you can sign in as usual.
        </p>
        <Link
          href="/sign-in"
          className={buttonVariants({ className: "w-full" })}
        >
          Sign in
        </Link>
      </div>
    </AuthCard>
  );
}

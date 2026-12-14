import { ArrowLeftIcon, ShieldAlertIcon } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/*
 * What a granted admin without two-step verification sees anywhere in the
 * admin area: why there is no access yet and the one place to fix it.
 * Nothing else of the area (no navigation, no data).
 */
export function AdminNeedsTwoFactor() {
  return (
    <main
      className="flex min-h-dvh flex-1 items-center justify-center px-4 py-10"
      data-testid="admin-needs-two-factor"
    >
      <div className="flex w-full max-w-md flex-col gap-6 rounded-3xl bg-surface p-6 shadow-surface sm:p-8">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-warning-soft text-warning-soft-foreground">
          <ShieldAlertIcon aria-hidden className="size-6" />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="text-balance font-semibold text-xl tracking-tight">
            Turn on two-step verification
          </h1>
          <p className="text-pretty text-muted-foreground text-sm">
            Admin access needs two-step verification on your account, so a
            stolen password alone can never open it. Turn it on in your security
            settings, then come back here.
          </p>
        </div>
        <ol className="flex flex-col gap-2 text-sm">
          {[
            "Open Settings › Security.",
            "Under Two-step verification, scan the code with an authenticator app.",
            "Enter the 6-digit code it shows, then return to this page.",
          ].map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-default font-medium text-xs tabular-nums">
                {index + 1}
              </span>
              <span className="text-pretty text-muted-foreground">{step}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link
            href="/"
            className={buttonVariants({
              variant: "tertiary",
              className: "w-full sm:w-fit",
            })}
          >
            <ArrowLeftIcon aria-hidden />
            Back to chat
          </Link>
          <Link
            href="/settings/security"
            className={buttonVariants({ className: "w-full sm:w-fit" })}
          >
            Open security settings
          </Link>
        </div>
      </div>
    </main>
  );
}

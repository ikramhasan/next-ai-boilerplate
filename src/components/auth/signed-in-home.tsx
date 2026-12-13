import { SettingsIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { UserChip } from "@/components/settings/settings-shell";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { siteConfig } from "@/config/site";

/**
 * The minimal signed-in home. A placeholder for the real app shell: replace
 * freely, but keep the `requireUser()` call in the page.
 */
export function SignedInHome({
  user,
  signOut,
}: {
  user: { name: string; email: string; image: string | null };
  /** The sign-out control (`<SignOutButton />` in the app). */
  signOut: ReactNode;
}) {
  return (
    <>
      <header className="flex items-center gap-2 border-b px-4 pt-[env(safe-area-inset-top)] sm:px-6">
        <span className="flex h-14 items-center font-medium text-sm">
          {siteConfig.name}
        </span>
        <div className="ms-auto flex items-center gap-1">
          <ThemeToggle />
          <Link
            href="/settings"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            <SettingsIcon />
            Settings
          </Link>
          {signOut}
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <UserChip name={user.name} email={user.email} image={user.image} />
        <h1 className="max-w-xl text-balance font-semibold text-3xl tracking-tight">
          Welcome, {user.name}
        </h1>
        <p className="max-w-md text-pretty text-muted-foreground">
          You are signed in as{" "}
          <span className="break-all font-medium text-foreground">
            {user.email}
          </span>
          .
        </p>
      </main>
    </>
  );
}

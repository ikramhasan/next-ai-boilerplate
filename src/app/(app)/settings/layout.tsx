import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { SettingsShell, UserChip } from "@/components/settings/settings-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/session";

/*
 * THE PATTERN TO COPY for signed-in layouts with Cache Components.
 *
 * Reading the session is request-time data, so it cannot be part of the
 * prerendered shell. The layout itself never awaits it: the static frame
 * (header, tabs) prerenders, and only the user-specific piece (`Account`)
 * waits for the request, behind its own <Suspense>. `{children}` is not held
 * behind the session either; each page reads the user inside its own
 * <Suspense> (see `./page.tsx`). `requireUser()` is cached per request, so
 * the layout and the page share one database lookup.
 *
 * A layout check is never the only check: layouts do not re-render on
 * client navigations, and pages render even if a layout redirects. Every
 * page and data function calls `requireUser()` / `requireApiUser()` itself.
 */
export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <SettingsShell
      account={
        <Suspense fallback={<Skeleton className="h-8 w-24 rounded-full" />}>
          <Account />
        </Suspense>
      }
    >
      {children}
    </SettingsShell>
  );
}

async function Account() {
  const user = await requireUser("/settings");
  return (
    <div className="flex items-center gap-1">
      <UserChip name={user.name} email={user.email} image={user.image} />
      <SignOutButton />
    </div>
  );
}

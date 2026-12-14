"use client";

import { cn } from "cn";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/app-header";

const NAV: { href: Route; label: string }[] = [
  { href: "/settings", label: "Profile" },
  { href: "/settings/security", label: "Security" },
];

/**
 * The settings pages inside the app shell: the shell's header bar, the
 * section tabs, and the page. The account menu, theme and sign-out live in
 * the sidebar.
 */
export function SettingsShell({
  children,
  activeHref,
}: {
  children: ReactNode;
  /** Overrides the current path (stories). */
  activeHref?: string;
}) {
  const pathname = usePathname();
  const current = activeHref ?? pathname;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title="Settings" />
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <div className="flex flex-col gap-4">
          <h1 className="font-semibold text-2xl tracking-tight">Settings</h1>
          <nav aria-label="Settings sections">
            <ul className="flex gap-1 rounded-2xl bg-surface-secondary p-1 sm:w-fit">
              {NAV.map((item) => {
                const active = current === item.href;
                return (
                  <li key={item.href} className="flex-1 sm:flex-none">
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center justify-center rounded-xl px-4 font-medium text-sm outline-none transition-[background-color,color,box-shadow] duration-150 focus-visible:focus-ring",
                        active
                          ? "bg-surface text-foreground shadow-surface"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
        <div className="flex flex-col gap-6">{children}</div>
      </div>
    </div>
  );
}

"use client";

import { cn } from "cn";
import { ArrowLeftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

const NAV: { href: Route; label: string }[] = [
  { href: "/settings", label: "Profile" },
  { href: "/settings/security", label: "Security" },
];

/**
 * The frame of the settings pages: a slim header, the section tabs, and the
 * page. `account` is the signed-in user's chip and sign-out button; the
 * layout streams it in behind its own Suspense boundary.
 */
export function SettingsShell({
  account,
  children,
  activeHref,
}: {
  account: ReactNode;
  children: ReactNode;
  /** Overrides the current path (stories). */
  activeHref?: string;
}) {
  const pathname = usePathname();
  const current = activeHref ?? pathname;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/80 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-2 px-4 sm:px-6">
          <Link
            href="/"
            className="-ms-2 flex h-10 items-center gap-1.5 rounded-xl px-2 font-medium text-sm outline-none hover:bg-default focus-visible:focus-ring"
          >
            <ArrowLeftIcon aria-hidden className="size-4" />
            Back
          </Link>
          <div className="ms-auto flex items-center gap-1">
            <ThemeToggle />
            {account}
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-6 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-10">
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
        <main className="flex flex-col gap-6">{children}</main>
      </div>
    </div>
  );
}

/** The signed-in user's avatar and name for headers. */
export function UserChip({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image: string | null;
}) {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <div className="flex min-w-0 items-center gap-2 px-1" title={email}>
      <Avatar size="sm">
        {image ? <AvatarImage src={image} alt="" /> : null}
        <AvatarFallback>{letters || "?"}</AvatarFallback>
      </Avatar>
      <span className="hidden max-w-40 truncate font-medium text-sm sm:block">
        {name}
      </span>
    </div>
  );
}

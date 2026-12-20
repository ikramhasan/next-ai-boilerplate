"use client";

import { cn } from "cn";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, type ReactNode, use, useEffect, useRef } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { isLocale } from "@/i18n/config";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";

const NAV: {
  href: AppHref;
  label: "profile" | "security" | "permissions" | "memory" | "creditUsage";
}[] = [
  { href: "/settings", label: "profile" },
  { href: "/settings/security", label: "security" },
  { href: "/settings/permissions", label: "permissions" },
  { href: "/settings/memory", label: "memory" },
  { href: "/settings/usage", label: "creditUsage" },
];

const CurrentPathContext = createContext<string | null>(null);

/** One section tab. Optional sections render theirs from the server. */
export function SettingsNavItem({
  href,
  label,
}: {
  href: AppHref;
  label: string;
}) {
  const active = use(CurrentPathContext) === href;
  const ref = useRef<HTMLAnchorElement>(null);
  // On a phone the tabs scroll sideways: keep the current one in view.
  useEffect(() => {
    const tab = ref.current;
    const strip = tab?.closest("ul");
    if (!(active && tab && strip)) {
      return;
    }
    const box = strip.getBoundingClientRect();
    const own = tab.getBoundingClientRect();
    if (own.left < box.left || own.right > box.right) {
      strip.scrollLeft += own.left - box.left - (box.width - own.width) / 2;
    }
  }, [active]);
  return (
    <li className="flex-auto sm:flex-none">
      <Link
        ref={ref}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-9 items-center justify-center whitespace-nowrap rounded-xl px-2.5 font-medium text-sm outline-none sm:px-4 transition-[background-color,color,box-shadow] duration-150 focus-visible:focus-ring",
          active
            ? "bg-surface text-foreground shadow-surface"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        {label}
      </Link>
    </li>
  );
}

/**
 * The path as the browser has it. A settings page is prerendered at its
 * rewritten path (`/<locale>/settings/...`) and served at the URL without
 * the language, so the server and the browser must both drop the segment
 * or the current tab is marked in neither (the attribute would differ at
 * hydration, which React leaves as the server wrote it).
 */
function withoutLocale(pathname: string): string {
  const [, first, ...rest] = pathname.split("/");
  return isLocale(first) ? `/${rest.join("/")}` : pathname;
}

/**
 * The settings pages inside the app shell: the shell's header bar, the
 * section tabs, and the page. The account menu, theme and sign-out live in
 * the sidebar. Tabs of optional features (dictation) come in `moreItems`,
 * decided per request on the server.
 */
export function SettingsShell({
  children,
  moreItems,
  activeHref,
}: {
  children: ReactNode;
  /** More `SettingsNavItem`s after the fixed ones. */
  moreItems?: ReactNode;
  /** Overrides the current path (stories). */
  activeHref?: string;
}) {
  const t = useTranslations("settings.shell");
  const pathname = usePathname();
  const current = activeHref ?? withoutLocale(pathname);
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <div className="flex flex-col gap-4">
          <h1 className="font-semibold text-2xl tracking-tight">
            {t("title")}
          </h1>
          <nav aria-label={t("sectionsLabel")}>
            <ul className="scrollbar-none flex gap-1 overflow-x-auto rounded-2xl bg-surface-secondary p-1 sm:w-fit">
              <CurrentPathContext value={current}>
                {NAV.map((item) => (
                  <SettingsNavItem
                    key={item.href}
                    href={item.href}
                    label={t(item.label)}
                  />
                ))}
                {moreItems}
              </CurrentPathContext>
            </ul>
          </nav>
        </div>
        <div className="flex flex-col gap-6">{children}</div>
      </div>
    </div>
  );
}

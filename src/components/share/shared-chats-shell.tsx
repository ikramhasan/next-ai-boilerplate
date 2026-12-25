"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import {
  sectionTabClass,
  withoutLocale,
} from "@/components/app-shell/section-tabs";
import { Link } from "@/i18n/navigation";

const TABS = [
  { href: "/shared", label: "withMe" },
  { href: "/shared/by-me", label: "byMe" },
] as const;

/** The title and its two tabs, each a page of its own. */
export function SharedChatsTabs({ activeHref }: { activeHref: string }) {
  const t = useTranslations("sharing.lists");
  return (
    <nav aria-label={t("title")}>
      <ul className="flex gap-1 rounded-2xl bg-surface-secondary p-1 sm:w-fit">
        {TABS.map(({ href, label }) => (
          <li key={href} className="flex-1 sm:flex-none">
            <Link
              href={href}
              aria-current={activeHref === href ? "page" : undefined}
              className={sectionTabClass(activeHref === href)}
            >
              {t(label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** "Shared chats": the header bar, the title and the tabs over a list. */
export function SharedChatsShell({ children }: { children: ReactNode }) {
  const t = useTranslations("sharing.lists");
  const pathname = usePathname();
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <h1 className="text-balance font-semibold text-2xl tracking-tight">
          {t("title")}
        </h1>
        <SharedChatsTabs activeHref={withoutLocale(pathname)} />
        {children}
      </div>
    </div>
  );
}

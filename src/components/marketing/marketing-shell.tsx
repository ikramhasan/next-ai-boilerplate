import { SparklesIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { siteConfig } from "@/config/site";
import type { Locale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { LanguageSwitch } from "./language-switch";

const NAV_LINK =
  "rounded-lg px-3 py-2.5 text-muted-foreground outline-none transition-colors duration-100 hover:text-foreground focus-visible:focus-ring";
const FOOTER_LINK =
  "-mx-2 rounded-lg px-2 py-2.5 outline-none transition-colors duration-100 hover:text-foreground focus-visible:focus-ring";

/** The call to action: the page's ink, which reads on any theme. */
export const START_BUTTON =
  "inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-3xl bg-foreground font-medium text-background no-highlight outline-none transition-[scale,opacity] duration-150 ease-smooth hover:opacity-90 focus-visible:focus-ring active:scale-[0.97] motion-reduce:transition-none";

/**
 * The frame of every public page. Links into the app never prefetch: it is
 * another document with another stylesheet, wasted on most readers.
 */
export function MarketingShell({ children }: { children: ReactNode }) {
  const t = useTranslations("marketing");
  const locale = useLocale();
  return (
    <>
      <a
        href="#content"
        className="sr-only z-20 rounded-lg bg-surface px-4 py-2 font-medium text-sm shadow-overlay outline-none focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:focus-ring"
      >
        {t("nav.skip")}
      </a>
      <header className="sticky top-0 z-10 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link
            href="/"
            className="-mx-2 flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 font-semibold text-sm outline-none focus-visible:focus-ring"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <SparklesIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate">{siteConfig.name}</span>
          </Link>
          <nav
            aria-label={t("nav.label")}
            className="flex shrink-0 items-center text-sm"
          >
            <Link href="/blog" className={NAV_LINK}>
              {t("nav.blog")}
            </Link>
            <Link href="/sign-in" prefetch={false} className={NAV_LINK}>
              {t("nav.signIn")}
            </Link>
            <Link
              href="/sign-up"
              prefetch={false}
              className={`${START_BUTTON} ms-2 h-9 px-4 max-sm:hidden`}
            >
              {t("nav.start")}
            </Link>
          </nav>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <footer className="mx-auto mt-24 w-full max-w-5xl px-5 pb-[max(2rem,env(safe-area-inset-bottom))] text-muted-foreground text-sm sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-separator-tertiary border-t pt-6">
          <p>© {siteConfig.company.name}</p>
          <nav
            aria-label={t("footer.label")}
            className="flex flex-wrap items-center gap-x-6"
          >
            <Link href="/privacy" className={FOOTER_LINK}>
              {t("footer.privacy")}
            </Link>
            <Link href="/terms" className={FOOTER_LINK}>
              {t("footer.terms")}
            </Link>
            <a href="/feed.xml" className={FOOTER_LINK}>
              {t("footer.feed")}
            </a>
            <LanguageSwitch current={locale as Locale} />
          </nav>
        </div>
      </footer>
    </>
  );
}

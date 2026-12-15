import { SparklesIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CONTENT_WIDTH } from "@/components/chat/content-width";
import { ThemeToggle } from "@/components/theme-toggle";
import { siteConfig } from "@/config/site";
import { Link } from "@/i18n/navigation";

/*
 * The frame of a shared chat's page (`/share/<id>`), outside the app shell:
 * a slim bar (the app's name, the viewer's actions, the theme) and a column
 * as wide as the chat's (`CONTENT_WIDTH`). The page, its loading skeleton
 * and its "not available" state all use it, so nothing moves between them.
 * Pads for the notch and the home indicator.
 */
export function SharedChatFrame({
  actions,
  children,
}: {
  /** The bar's buttons, before the theme toggle. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)]">
      <header className="sticky top-0 z-20 shrink-0 bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <div className={`${CONTENT_WIDTH} flex h-14 items-center gap-2`}>
          <Link
            href="/"
            className="-ms-1 flex min-w-0 shrink items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-foreground outline-none focus-visible:focus-ring"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <SparklesIcon className="size-3.5" aria-hidden="true" />
            </span>
            <span className="truncate max-sm:sr-only">{siteConfig.name}</span>
          </Link>
          <div className="ms-auto flex shrink-0 items-center gap-1.5">
            {actions}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className={`${CONTENT_WIDTH} flex flex-1 flex-col`}>
        {children}
      </main>
      <div
        aria-hidden="true"
        className="shrink-0 pt-10 pb-[max(2rem,env(safe-area-inset-bottom))]"
      />
    </div>
  );
}

import type { ReactNode } from "react";
import { LanguageMenu } from "@/components/language-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { siteConfig } from "@/config/site";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";

/**
 * The frame every signed-out page shares: the product name, one card, an
 * optional line of links under it, and the language menu, so a visitor can
 * pick a language before signing in. Presentational; safe in stories.
 */
export function AuthCard({
  icon,
  title,
  description,
  children,
  footer,
}: {
  /** A state's mark (done, failed): centres the header under it. */
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-14 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-6">
      <div className="absolute end-3 top-[max(0.75rem,env(safe-area-inset-top))]">
        <ThemeToggle />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Link
          href="/"
          className="self-center rounded-lg px-2 py-1 font-semibold text-foreground text-sm outline-none focus-visible:focus-ring"
        >
          {siteConfig.name}
        </Link>
        <Card className="gap-5 p-6">
          <CardHeader
            className={
              icon ? "justify-items-center gap-1 text-center" : "gap-1"
            }
          >
            {icon ? (
              <div className="mb-4 flex justify-center">{icon}</div>
            ) : null}
            {/* The same for every visitor, so readable in a recording. The
                rest of the card is not: it can name an address. */}
            <CardTitle
              className="text-balance font-semibold text-lg leading-7"
              data-replay="show"
            >
              {typeof title === "string" ? <h1>{title}</h1> : title}
            </CardTitle>
            {description ? (
              <CardDescription className="text-pretty">
                {description}
              </CardDescription>
            ) : null}
          </CardHeader>
          {children ? (
            <CardContent className="gap-4">{children}</CardContent>
          ) : null}
        </Card>
        {footer ? (
          <p className="text-center text-muted-foreground text-sm">{footer}</p>
        ) : null}
        <div className="-mt-2 flex justify-center">
          <LanguageMenu />
        </div>
      </div>
    </main>
  );
}

/** An inline text link in auth copy. */
export function AuthLink({
  href,
  children,
}: {
  href: AppHref;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="rounded font-medium text-link underline-offset-4 outline-none hover:underline focus-visible:focus-ring"
    >
      {children}
    </Link>
  );
}

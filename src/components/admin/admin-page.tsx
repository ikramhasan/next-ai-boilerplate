import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";

/*
 * One admin page inside the admin shell: the slim header bar (the sidebar
 * button on phones, where you are), then the page at its width with its
 * title block. Everything below the title is the page's.
 */

export interface AdminCrumb {
  label: string;
  href?: AppHref;
}

export function AdminPage({
  title,
  description,
  crumbs,
  actions,
  className,
  children,
}: {
  /** The page's `<h1>`; also the header bar's last crumb. */
  title: ReactNode;
  description?: ReactNode;
  /** Parents shown in the header bar before the title. */
  crumbs?: readonly AdminCrumb[];
  /** Beside the title on wide screens, under it on phones. */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={<AdminCrumbs crumbs={crumbs} current={title} />} />
      <div
        className={cn(
          "mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8",
          className,
        )}
      >
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-balance font-semibold text-2xl tracking-tight [overflow-wrap:anywhere]">
              {title}
            </h1>
            {description ? (
              <p className="text-pretty text-muted-foreground text-sm">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          ) : null}
        </header>
        {children}
      </div>
    </div>
  );
}

/** Not prefetched: they lead up to pages the shell's navigation prefetches. */
function AdminCrumbs({
  crumbs = [],
  current,
}: {
  crumbs?: readonly AdminCrumb[];
  current: ReactNode;
}) {
  const t = useTranslations("admin.page");
  return (
    <nav aria-label={t("breadcrumb")} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        <li className="shrink-0 text-muted-foreground max-sm:sr-only">
          <Link
            href="/admin"
            prefetch={false}
            className="rounded-md outline-none hover:text-foreground focus-visible:focus-ring"
          >
            {t("admin")}
          </Link>
        </li>
        {crumbs.map((crumb, index) => (
          <li
            key={crumb.label}
            className="flex shrink-0 items-center gap-1 text-muted-foreground"
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3.5", index === 0 && "max-sm:hidden")}
            />
            {crumb.href ? (
              <Link
                href={crumb.href}
                prefetch={false}
                className="rounded-md outline-none hover:text-foreground focus-visible:focus-ring"
              >
                {crumb.label}
              </Link>
            ) : (
              crumb.label
            )}
          </li>
        ))}
        <li className="flex min-w-0 items-center gap-1">
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground",
              crumbs.length === 0 && "max-sm:hidden",
            )}
          />
          <span aria-current="page" className="truncate font-medium">
            {current}
          </span>
        </li>
      </ol>
    </nav>
  );
}

/** A titled block of a page (`<section>` with an `<h2>`). */
export function AdminSection({
  title,
  description,
  actions,
  className,
  children,
  id,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
  id?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex flex-col gap-3", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={headingId} className="font-semibold text-base">
            {title}
          </h2>
          {description ? (
            <p className="text-pretty text-muted-foreground text-sm">
              {description}
            </p>
          ) : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

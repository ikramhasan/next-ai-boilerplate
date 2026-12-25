import { cn } from "cn";
import { isLocale } from "@/i18n/config";

/*
 * Tabs that are pages (settings, shared chats): links in a pill track, the
 * current one raised.
 */

export function sectionTabClass(active: boolean): string {
  return cn(
    "flex h-9 items-center justify-center whitespace-nowrap rounded-xl px-2.5 font-medium text-sm outline-none sm:px-4 transition-[background-color,color,box-shadow] duration-150 focus-visible:focus-ring",
    active
      ? "bg-surface text-foreground shadow-surface"
      : "text-muted-foreground hover:text-foreground",
  );
}

/**
 * The path as the browser has it. Such a page is prerendered at its
 * rewritten path (`/<locale>/...`) and served at the URL without
 * the language, so the server and the browser must both drop the segment
 * or the current tab is marked in neither (the attribute would differ at
 * hydration, which React leaves as the server wrote it).
 */
export function withoutLocale(pathname: string): string {
  const [, first, ...rest] = pathname.split("/");
  return isLocale(first) ? `/${rest.join("/")}` : pathname;
}

"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import type { AppHref } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";

/*
 * A list's state lives in the URL (shareable, back and forward work). This
 * writes a list's own keys into the current query, keeps everyone else's
 * (the usage page's `range`, the storyboard's `story`), and navigates in a
 * transition so the current rows stay on screen until the next ones are
 * ready (`pending` dims them meanwhile).
 */
export function useAdminUrl(keys: readonly string[]) {
  const router = useAppRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, start] = useTransition();

  function hrefWith(params: URLSearchParams): AppHref {
    const next = new URLSearchParams(search.toString());
    for (const key of keys) {
      next.delete(key);
    }
    for (const [key, value] of params) {
      next.set(key, value);
    }
    const query = next.toString();
    return (query ? `${pathname}?${query}` : pathname) as AppHref;
  }

  function navigate(
    params: URLSearchParams,
    {
      replace = false,
      before,
    }: { replace?: boolean; before?: () => void } = {},
  ) {
    const href = hrefWith(params);
    start(() => {
      before?.();
      if (replace) {
        router.replace(href, { scroll: false });
      } else {
        router.push(href, { scroll: false });
      }
    });
  }

  return { pending, hrefWith, navigate };
}

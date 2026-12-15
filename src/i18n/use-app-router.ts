"use client";

import { useRouter } from "next/navigation";
import { type AppHref, toRoute } from "./navigation";

type NavigateOptions = Parameters<ReturnType<typeof useRouter>["push"]>[1];

/** `useRouter` from `next/navigation`, taking the app's page URLs. */
export function useAppRouter() {
  const router = useRouter();
  return {
    push: (href: AppHref, options?: NavigateOptions) =>
      router.push(toRoute(href), options),
    replace: (href: AppHref, options?: NavigateOptions) =>
      router.replace(toRoute(href), options),
    prefetch: (href: AppHref) => router.prefetch(toRoute(href)),
    refresh: () => router.refresh(),
    back: () => router.back(),
  };
}

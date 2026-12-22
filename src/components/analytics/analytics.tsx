"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { showAnalyticsPage } from "@/lib/analytics/browser";
import type { AnalyticsConfig } from "@/lib/analytics/config";

/**
 * Tells analytics which page this tab shows, which starts it on the first
 * one it may report on. Rendered by the root layout only in a build that has
 * analytics; nothing shows.
 */
export function Analytics({ config }: { config: AnalyticsConfig }) {
  const pathname = usePathname();
  const { key, host } = config;
  useEffect(
    () => showAnalyticsPage({ key, host }, pathname),
    [key, host, pathname],
  );
  return null;
}

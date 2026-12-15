"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, type Locale, readLocaleCookie } from "@/i18n/config";
import { GLOBAL_ERROR_MESSAGES } from "@/i18n/global-error-messages";
import "./globals.css";

// Replaces the root layout when it fails, so it must render its own
// <html>/<body> and cannot rely on providers, fonts, the theme script or
// the translations: the language comes from the locale cookie, and its two
// strings are bundled here.
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const locale = useSyncExternalStore(
    subscribe,
    cookieLocale,
    () => DEFAULT_LOCALE,
  );
  const t = GLOBAL_ERROR_MESSAGES[locale];
  useEffect(() => {
    // Replace with your error reporting service (Sentry, PostHog, …).
    console.error(error);
  }, [error]);

  return (
    <html lang={locale}>
      <body className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">{t.title}</h1>
        <button
          type="button"
          className="rounded-lg border px-3 py-1.5 text-sm"
          onClick={() => retry()}
        >
          {t.retry}
        </button>
      </body>
    </html>
  );
}

function subscribe(): () => void {
  return () => undefined;
}

function cookieLocale(): Locale {
  return readLocaleCookie(document.cookie) ?? DEFAULT_LOCALE;
}

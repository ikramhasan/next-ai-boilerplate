"use client";

import { type CSSProperties, useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, type Locale, readLocaleCookie } from "@/i18n/config";
import { GLOBAL_ERROR_MESSAGES } from "@/i18n/global-error-messages";
import { log } from "@/lib/log";

// Replaces the root layout when it fails, so it must render its own
// <html>/<body> and cannot rely on providers, fonts, the theme script or
// the translations: the language comes from the locale cookie, and its two
// strings are bundled here. No stylesheet either: Next.js would preload it on
// every page, the public ones included, which never use the app's.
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
    log.error("[page] rendering failed", error);
  }, [error]);

  return (
    <html lang={locale}>
      <body style={BODY}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>{t.title}</h1>
        <button
          type="button"
          style={{ padding: "8px 16px", font: "inherit", fontSize: 14 }}
          onClick={() => retry()}
        >
          {t.retry}
        </button>
      </body>
    </html>
  );
}

const BODY: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 16,
  minHeight: "100svh",
  margin: 0,
  padding: "0 24px",
  textAlign: "center",
  fontFamily: "system-ui, sans-serif",
  colorScheme: "light dark",
};

function subscribe(): () => void {
  return () => undefined;
}

function cookieLocale(): Locale {
  return readLocaleCookie(document.cookie) ?? DEFAULT_LOCALE;
}

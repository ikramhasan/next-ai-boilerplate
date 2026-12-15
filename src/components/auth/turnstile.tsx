"use client";

import { useLocale } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { env } from "@/env";
import type { Locale } from "@/i18n/config";

/*
 * Cloudflare Turnstile, rendered explicitly so React owns the lifecycle.
 * The token is single-use: callers bump `resetKey` after every submit to get
 * a fresh one. CSP allows https://challenges.cloudflare.com for the script
 * and its iframe (see next.config.ts).
 */

type TurnstileApi = {
  render: (
    element: HTMLElement,
    options: Record<string, unknown>,
  ) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * The widget's own language for each of ours. Turnstile has no Bengali:
 * "auto" lets it follow the browser, then fall back to English.
 */
const WIDGET_LANGUAGE: Record<Locale, string> = {
  en: "en",
  bn: "auto",
};

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile
        ? resolve(window.turnstile)
        : reject(new Error("Turnstile failed to load"));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function Turnstile({
  siteKey,
  onToken,
  resetKey = 0,
  action,
  language,
}: {
  siteKey: string;
  /** A fresh token, or null when it expired, failed or was reset. */
  onToken: (token: string | null) => void;
  /** Change to request a new token. */
  resetKey?: number;
  action?: string;
  /** Turnstile's `language` option. */
  language: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  });

  useEffect(() => {
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) {
          return;
        }
        widgetId.current =
          api.render(container.current, {
            sitekey: siteKey,
            action,
            language,
            theme: "auto",
            size: "flexible",
            callback: (token: string) => onTokenRef.current(token),
            "expired-callback": () => onTokenRef.current(null),
            "error-callback": () => {
              onTokenRef.current(null);
              // Returning true tells Turnstile we handled it (no console error).
              return true;
            },
          }) ?? null;
      })
      .catch(() => onTokenRef.current(null));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current);
      }
      widgetId.current = null;
    };
  }, [siteKey, action, language]);

  useEffect(() => {
    if (resetKey > 0 && widgetId.current && window.turnstile) {
      onTokenRef.current(null);
      window.turnstile.reset(widgetId.current);
    }
  }, [resetKey]);

  // Turnstile's flexible widget is 65px tall; reserving it avoids a jump.
  return <div ref={container} className="min-h-[65px] w-full" />;
}

/** Token state for a form protected by Turnstile. */
export function useCaptcha() {
  const locale = useLocale();
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  return {
    token,
    /** Render this where the widget goes. */
    widget: (
      <Turnstile
        siteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
        onToken={setToken}
        resetKey={resetKey}
        language={WIDGET_LANGUAGE[locale]}
      />
    ),
    /** Tokens are single-use: call after every submit. */
    reset: () => setResetKey((key) => key + 1),
  };
}

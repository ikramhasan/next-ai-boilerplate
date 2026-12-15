"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";
import { setLocale } from "@/i18n/actions";
import type { Locale } from "@/i18n/config";

/*
 * Follows the account's language across devices: when the language saved
 * on the account (`user.locale`) is not the one this page is in (another
 * device changed it, or this browser's cookie is older), save it for this
 * browser too and reload into it. Renders nothing.
 *
 * Loop guard: it acts only when the two differ, reloads only after the
 * cookie was set (so the reloaded page is in `saved` and the two agree),
 * and tries each saved value once until a page is in sync again (should a
 * reload not land in `saved`, it stops instead of reloading forever).
 */

const ATTEMPT_KEY = "app_locale_sync";

export function LocaleSync({ saved }: { saved: Locale }) {
  const current = useLocale();
  useEffect(() => {
    if (saved === current) {
      // In sync: a later change on another device may act again.
      try {
        sessionStorage.removeItem(ATTEMPT_KEY);
      } catch {
        // Storage refused: nothing to clear.
      }
      return;
    }
    try {
      if (sessionStorage.getItem(ATTEMPT_KEY) === saved) {
        return;
      }
      sessionStorage.setItem(ATTEMPT_KEY, saved);
    } catch {
      // Storage refused (private mode): the cookie check below still holds.
    }
    let cancelled = false;
    setLocale({ locale: saved })
      .then((result) => {
        if (!cancelled && result.ok) {
          window.location.reload();
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [saved, current]);
  return null;
}

"use client";

import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/config";

/**
 * The other languages, by name. Not `LanguageMenu`: its popup and select
 * would be most of a public page's script.
 */
export function LanguageSwitch({ current }: { current: Locale }) {
  const [pending, startTransition] = useTransition();
  return LOCALES.filter((locale) => locale !== current).map((locale) => (
    <button
      key={locale}
      type="button"
      lang={locale}
      disabled={pending}
      className="-mx-2 rounded-lg px-2 py-2.5 outline-none transition-colors duration-100 hover:text-foreground focus-visible:focus-ring disabled:opacity-50"
      onClick={() =>
        startTransition(async () => {
          const result = await setLocale({ locale }).catch(() => null);
          if (result?.ok) {
            window.location.reload();
          }
        })
      }
    >
      {LOCALE_NAMES[locale]}
    </button>
  ));
}

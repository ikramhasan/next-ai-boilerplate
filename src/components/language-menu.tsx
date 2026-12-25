"use client";

import { LanguagesIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { setLocale } from "@/i18n/actions";
import { isLocale, LOCALE_NAMES, LOCALES, type Locale } from "@/i18n/config";

/*
 * Choosing the interface language. Every switcher goes through
 * `useChangeLocale`: the choice is saved (`setLocale`: this browser's
 * cookie, and the account when signed in), then the page reloads, since
 * the whole page, its static shell included, is rendered per language.
 * Language names are always shown in their own language.
 */

const ITEMS = LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] }));

/** Save a language and reload into it. `pending` until the reload. */
export function useChangeLocale() {
  const current = useLocale();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  function change(next: Locale) {
    if (next === current) {
      return;
    }
    setFailed(false);
    startTransition(async () => {
      try {
        const result = await setLocale({ locale: next });
        if (!result.ok) {
          setFailed(true);
          return;
        }
        window.location.reload();
        // Stay pending until the page goes away.
        await new Promise(() => undefined);
      } catch {
        setFailed(true);
      }
    });
  }
  return { locale: current, change, pending, failed };
}

/** A labelled select, for a settings page. */
export function LanguageSelect({ id }: { id?: string }) {
  const t = useTranslations("common.language");
  const { locale, change, pending, failed } = useChangeLocale();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select
          items={ITEMS}
          value={locale}
          onValueChange={(value) => {
            if (isLocale(value)) {
              change(value);
            }
          }}
          disabled={pending}
        >
          <SelectTrigger id={id} aria-label={t("label")} className="min-w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ITEMS.map((item) => (
              <SelectItem key={item.value} value={item.value} lang={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {pending ? <Spinner size="sm" /> : null}
      </div>
      {failed ? (
        <p role="alert" className="text-danger text-sm">
          {t("failed")}
        </p>
      ) : null}
    </div>
  );
}

/** A small globe button with the languages, for pages without settings. */
export function LanguageMenu() {
  const t = useTranslations("common.language");
  const { locale, change, pending } = useChangeLocale();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("current", { language: LOCALE_NAMES[locale] })}
            disabled={pending}
            className="gap-1.5 text-muted-foreground"
          />
        }
      >
        {pending ? <Spinner size="sm" /> : <LanguagesIcon />}
        <span lang={locale}>{LOCALE_NAMES[locale]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => {
            if (isLocale(value)) {
              change(value);
            }
          }}
        >
          {ITEMS.map((item) => (
            <DropdownMenuRadioItem
              key={item.value}
              value={item.value}
              lang={item.value}
            >
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

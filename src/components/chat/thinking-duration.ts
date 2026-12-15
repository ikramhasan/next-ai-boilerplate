import type { useTranslations } from "next-intl";
import { intlLocale, type Locale } from "@/i18n/config";

/** A translator for `chat.thinking` (`useTranslations("chat.thinking")`). */
type ThinkingTranslator = ReturnType<typeof useTranslations<"chat.thinking">>;

const numbers = new Map<
  Locale,
  { plain: Intl.NumberFormat; padded: Intl.NumberFormat }
>();

function numbersFor(locale: Locale) {
  let formats = numbers.get(locale);
  if (!formats) {
    const tag = intlLocale(locale);
    formats = {
      plain: new Intl.NumberFormat(tag, { useGrouping: false }),
      padded: new Intl.NumberFormat(tag, {
        useGrouping: false,
        minimumIntegerDigits: 2,
      }),
    };
    numbers.set(locale, formats);
  }
  return formats;
}

/**
 * "Thought for <this>": under a second says so, then whole seconds, then
 * minutes and seconds ("5s", "2m 05s" in English). One format for durations
 * measured live in the tab and recorded by the server.
 */
export function formatThinkingDuration(
  ms: number,
  t: ThinkingTranslator,
  locale: Locale,
): string {
  if (!Number.isFinite(ms) || ms < 1000) {
    return t("lessThanSecond");
  }
  const { plain, padded } = numbersFor(locale);
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return t("seconds", { seconds: plain.format(seconds) });
  }
  return t("minutes", {
    minutes: plain.format(Math.floor(seconds / 60)),
    seconds: padded.format(seconds % 60),
  });
}

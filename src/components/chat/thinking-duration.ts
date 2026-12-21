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

/** When each reasoning part started and ended streaming, in this tab. */
type ThinkingTimes = Map<string, { start: number; end?: number }>;

/** A reasoning part as the clock sees it. */
interface ThinkingItem {
  key: string;
  streaming: boolean;
}

export function sumMeasured(
  times: ThinkingTimes | undefined,
  reasoning: readonly ThinkingItem[],
): number | undefined {
  let total = 0;
  let known = false;
  for (const item of reasoning) {
    const entry = times?.get(item.key);
    if (entry?.end) {
      total += entry.end - entry.start;
      known = true;
    }
  }
  return known ? total : undefined;
}

/**
 * Start the clock on reasoning that streams, stop it on reasoning that
 * ended. When the screen was out of view since the clock started (it was
 * shown again after `start`, `lastShown`), the moment it ended is unknown:
 * the clock is dropped, and the server's number shows once the turn's
 * final copy arrives.
 */
export function markTimes(
  times: ThinkingTimes,
  reasoning: readonly ThinkingItem[],
  measuring: boolean,
  lastShown: number,
) {
  for (const item of reasoning) {
    const entry = times.get(item.key);
    if (item.streaming) {
      if (!entry && measuring) {
        times.set(item.key, { start: Date.now() });
      }
    } else if (entry && !entry.end) {
      if (entry.start < lastShown) {
        times.delete(item.key);
      } else {
        entry.end = Date.now();
      }
    }
  }
}

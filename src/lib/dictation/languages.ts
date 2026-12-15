/*
 * The languages Soniox transcribes, as the ISO codes `language_hints`
 * takes, from https://docs.soniox.com/stt/concepts/supported-languages
 * (read 2026-12-15; 63 languages). An unsupported hint may be refused, so
 * hints are only ever taken from this list.
 *
 * Hints only bias recognition: with language identification on, every
 * supported language is still heard, and the speaker may switch mid-sentence.
 */

const SONIOX_LANGUAGES = new Set([
  "af",
  "sq",
  "ar",
  "az",
  "eu",
  "be",
  "bn",
  "bs",
  "bg",
  "ca",
  "zh",
  "hr",
  "cs",
  "da",
  "nl",
  "en",
  "et",
  "fi",
  "fr",
  "gl",
  "de",
  "el",
  "gu",
  "he",
  "hi",
  "hu",
  "is",
  "id",
  "it",
  "ja",
  "kn",
  "kk",
  "ko",
  "lv",
  "lt",
  "mk",
  "ms",
  "ml",
  "mr",
  "no",
  "fa",
  "pl",
  "pt",
  "pa",
  "ro",
  "ru",
  "sr",
  "sk",
  "sl",
  "es",
  "su",
  "sw",
  "sv",
  "tl",
  "ta",
  "te",
  "th",
  "tr",
  "uk",
  "ur",
  "uz",
  "vi",
  "cy",
]);

// Browser tags whose primary subtag differs from Soniox's code: Norwegian
// Bokmål and Nynorsk, Filipino, and the legacy Hebrew and Indonesian codes.
const ALIASES: Record<string, string> = {
  nb: "no",
  nn: "no",
  fil: "tl",
  iw: "he",
  in: "id",
};

/** At most this many hints: the user's first few languages are what matter. */
const MAX_HINTS = 5;

/**
 * `language_hints` from the browser's preferred languages
 * (`navigator.languages`): primary subtags, unique, supported only, in the
 * user's order. Empty when none match (then no hints are sent).
 */
export function languageHints(preferred: readonly string[]): string[] {
  const hints: string[] = [];
  for (const tag of preferred) {
    const primary = tag.trim().toLowerCase().split(/[-_]/)[0] ?? "";
    const code = ALIASES[primary] ?? primary;
    if (SONIOX_LANGUAGES.has(code) && !hints.includes(code)) {
      hints.push(code);
    }
    if (hints.length === MAX_HINTS) {
      break;
    }
  }
  return hints;
}

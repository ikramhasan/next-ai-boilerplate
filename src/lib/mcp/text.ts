/*
 * Text a server wrote, before a person or the model reads it. It is never
 * trusted, but it must at least be what it looks like: characters nobody
 * sees (tags, zero-width, direction overrides, controls) can hide words
 * from the user that the model still reads. Pure and client-safe.
 */

/*
 * Joiners and emoji selectors stay where a script or an emoji is spelled
 * with them (Bengali is); anywhere else they are as hidden as the rest.
 */
const JOINER_IN_PLACE =
  "(?<=\\ufe0f|(?!\\p{Default_Ignorable_Code_Point}|\\p{Script=Latin})[\\p{L}\\p{M}\\p{Extended_Pictographic}\\p{Emoji_Modifier}])[\\u200c\\u200d]";
const SELECTOR_IN_PLACE =
  "(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}0-9#*])[\\ufe0e\\ufe0f]";
const HIDDEN = new RegExp(
  `(?!${JOINER_IN_PLACE}|${SELECTOR_IN_PLACE})\\p{Default_Ignorable_Code_Point}`,
  "gu",
);

const INVISIBLE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what it removes
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;

export function visibleText(text: string): string {
  return text.replace(INVISIBLE, "").replace(HIDDEN, "");
}

const named = (char: string) =>
  `[U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`;

/** The same characters made plain to see, for what the user must judge. */
export function markInvisible(text: string): string {
  return text.replace(INVISIBLE, named).replace(HIDDEN, named);
}

/** One line of at most `max` characters; undefined when nothing is left. */
export function oneLine(text: unknown, max: number): string | undefined {
  return cut(typeof text === "string" ? text.replace(/\s+/g, " ") : text, max);
}

/** At most `max` characters, invisible ones removed. */
export function cut(text: unknown, max: number): string | undefined {
  if (typeof text !== "string") {
    return undefined;
  }
  const clean = visibleText(text).trim();
  if (clean.length <= max) {
    return clean || undefined;
  }
  // Never half of a surrogate pair.
  return `${clean.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "")}…`;
}

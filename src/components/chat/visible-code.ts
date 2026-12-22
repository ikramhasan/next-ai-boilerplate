/*
 * Code as someone deciding whether to run it must see it. Pure.
 *
 * Python and bash treat characters a browser does not draw: a lone carriage
 * return ends a Python comment, and a bidi override shows a line in another
 * order than it runs in. They are written out here (`\\u202e`), so nothing in
 * the code can look like something else. Joiners stay: Bengali text and emoji
 * are spelled with them.
 */

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u00a0]/gu;
const KEPT = new Set(["\n", "\t", "\u200c", "\u200d"]);

export function visibleCode(code: string): string {
  return code
    .replace(/\r\n?/g, "\n")
    .replace(INVISIBLE, (character) =>
      KEPT.has(character)
        ? character
        : `\\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`,
    );
}

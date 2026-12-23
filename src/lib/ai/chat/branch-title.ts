/*
 * What a branched chat is called: "Branch · Trip planning", then
 * "Branch 2 · Trip planning". The word never stacks: a branch of a branch
 * is the next one of the same conversation, whatever language the first
 * was named in. Pure.
 */

export interface BranchTitleFormat {
  first: (title: string) => string;
  numbered: (number: number, title: string) => string;
}

/** Room for the longest "Branch 12 · " in any language. */
const PREFIX_CHARS = 20;

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

/** The title without the prefix a branch was given, in any language. */
function withoutPrefix(
  title: string,
  formats: readonly BranchTitleFormat[],
): string {
  for (const format of formats) {
    for (const prefix of [format.first(""), format.numbered(2, "")]) {
      const pattern = escapeRegExp(prefix).replace(/\p{Nd}+/u, "\\p{Nd}+");
      const rest = title.replace(new RegExp(`^${pattern}`, "u"), "");
      if (rest !== title && rest.length > 0) {
        return rest;
      }
    }
  }
  return title;
}

/** The conversation's own name, short enough to take a prefix. */
export function branchBase(
  title: string,
  formats: readonly BranchTitleFormat[],
  maxChars: number,
): string {
  // By code point: never half an emoji.
  let base = "";
  for (const char of withoutPrefix(title, formats)) {
    if (base.length + char.length > maxChars - PREFIX_CHARS) {
      break;
    }
    base += char;
  }
  return base.trim();
}

/** The first name for a branch of `base` that no chat has yet. */
export function branchTitle(
  base: string,
  taken: ReadonlySet<string>,
  format: BranchTitleFormat,
): string {
  let title = format.first(base);
  for (let number = 2; taken.has(title); number++) {
    title = format.numbered(number, base);
  }
  return title;
}

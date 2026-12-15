/*
 * Where dictated words go in the message: at the caret, in place of a
 * selection, with a space where two words would otherwise touch and none
 * where the text already has one, at the start of the field, after a line
 * break, before punctuation, or next to CJK (which is written without
 * spaces). Pure and client-safe.
 */

// Closing punctuation takes no space before it (Latin, CJK full-width).
const CLOSES = /^[.,!?;:…)\]}%'"’”»、。，．！？；：」』）】〕〉》]/u;
// Opening punctuation takes no space after it.
const OPENS = /[([{¿¡'"‘“«「『（【〔〈《]$/u;
// Chinese and Japanese are written without spaces between words (Korean,
// with them, is spaced like Latin text).
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;

function lastChar(text: string): string {
  return Array.from(text.slice(-2)).at(-1) ?? "";
}

function firstChar(text: string): string {
  return Array.from(text.slice(0, 2))[0] ?? "";
}

/** Whether `left` and `right` need a space between them. */
export function needsSpace(left: string, right: string): boolean {
  const a = lastChar(left);
  const b = firstChar(right);
  if (!(a && b)) {
    return false;
  }
  if (/\s/u.test(a) || /\s/u.test(b)) {
    return false;
  }
  if (CLOSES.test(b) || OPENS.test(a)) {
    return false;
  }
  return !(CJK.test(a) || CJK.test(b));
}

export interface Splice {
  /** The whole message with the dictated text in it. */
  value: string;
  /** Just after the dictated text (before any space added after it). */
  caret: number;
}

/** The message with `dictated` between `before` and `after`. */
export function spliceDictation(
  before: string,
  dictated: string,
  after: string,
): Splice {
  // A transcript's first token carries the space it would have after an
  // earlier word; the join below decides that instead.
  const body = dictated.replace(/^\s+/u, "");
  if (!body) {
    return { value: before + after, caret: before.length };
  }
  const lead = needsSpace(before, body) ? " " : "";
  const trail = needsSpace(body, after) ? " " : "";
  return {
    value: before + lead + body + trail + after,
    caret: before.length + lead.length + body.length,
  };
}

export interface DictationView {
  /** The message up to the end of the settled words. */
  committed: string;
  /** The provisional words, shown in a lighter tone. */
  interim: string;
  /** The rest of the message after them. */
  rest: string;
}

/**
 * What the field shows while dictating: the settled text as it will be
 * saved, the provisional words right after it, then the rest.
 */
export function dictationView(
  before: string,
  final: string,
  interim: string,
  after: string,
): DictationView {
  const spoken = final + interim;
  const body = spoken.replace(/^\s+/u, "");
  const stripped = spoken.length - body.length;
  const finalLength = Math.max(0, final.length - stripped);
  const lead = body && needsSpace(before, body) ? " " : "";
  const trail = body && needsSpace(body, after) ? " " : "";
  return {
    committed: before + lead + body.slice(0, finalLength),
    interim: body.slice(finalLength),
    rest: trail + after,
  };
}

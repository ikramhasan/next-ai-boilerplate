import { MAX_TEXT_BYTES } from "@/lib/attachments/limits";

/*
 * Text uploads (CSV, TSV, plain text, Markdown) and the text the spreadsheet
 * reader writes. Pure and deterministic: the same bytes always give the same
 * string, because the stored result is what the model reads on every turn.
 */

export type DecodedText =
  { ok: true; text: string } | { ok: false; code: "not_text" | "empty" };

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

// NUL and the C0 controls besides tab, line feed, form feed and carriage
// return: text editors never write them, binary files are full of them.
// Applied to every encoding, so a valid-UTF-8 binary (all zeros, say) is
// still refused.
// biome-ignore lint/suspicious/noControlCharactersInRegex: the point of it.
const BINARY_CONTROLS = /[\u0000-\u0008\u000b\u000e-\u001f]/;

/** Text no upload may hold (`not_text`). */
export function hasBinaryControls(text: string): boolean {
  return BINARY_CONTROLS.test(text);
}

function hasPrefix(bytes: Uint8Array, prefix: readonly number[]) {
  return prefix.every((byte, index) => bytes[index] === byte);
}

function decodeStrict(label: string, bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return null;
  }
}

function decodeAny(bytes: Uint8Array): string | null {
  if (hasPrefix(bytes, UTF8_BOM)) {
    return decodeStrict("utf-8", bytes.subarray(3));
  }
  if (hasPrefix(bytes, [0xff, 0xfe])) {
    return decodeStrict("utf-16le", bytes.subarray(2));
  }
  if (hasPrefix(bytes, [0xfe, 0xff])) {
    return decodeStrict("utf-16be", bytes.subarray(2));
  }
  const utf8 = decodeStrict("utf-8", bytes);
  if (utf8 !== null) {
    return utf8;
  }
  // Not UTF-8: most likely an older Windows export. Windows-1252 maps every
  // byte, so the control check below is what tells it from binary.
  return decodeStrict("windows-1252", bytes);
}

/**
 * Decode an upload that should be text: a UTF-8 BOM is dropped, a UTF-16
 * BOM picks UTF-16, otherwise strict UTF-8, otherwise Windows-1252. Line
 * endings are kept as they are. Anything with binary control characters is
 * `not_text`; text that is empty or only whitespace is `empty`.
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  const text = decodeAny(bytes);
  if (text === null || hasBinaryControls(text)) {
    return { ok: false, code: "not_text" };
  }
  if (text.trim() === "") {
    return { ok: false, code: "empty" };
  }
  return { ok: true, text };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Lines in a text: a final line without a line feed counts too. */
function countLines(text: string): number {
  let lines = 0;
  for (let index = text.indexOf("\n"); index >= 0; ) {
    lines++;
    index = text.indexOf("\n", index + 1);
  }
  return text.endsWith("\n") || text === "" ? lines : lines + 1;
}

// Room kept for the marker line; it is far shorter than this.
const MARKER_ROOM = 256;

/**
 * The text as it is when it fits in `maxBytes` of UTF-8; otherwise cut at
 * the last whole line that fits (inside a line, at a code point, when the
 * first line alone is too long) with one marker line appended that says so.
 * The result, marker included, is never longer than `maxBytes`.
 */
export function capText(
  text: string,
  maxBytes: number = MAX_TEXT_BYTES,
): { text: string; truncated: boolean } {
  const bytes = encoder.encode(text);
  if (bytes.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  const room = Math.max(0, maxBytes - MARKER_ROOM);
  const lastLineFeed = bytes.lastIndexOf(0x0a, room - 1);
  let kept: string;
  let partial: boolean;
  if (lastLineFeed >= 0) {
    kept = decoder.decode(bytes.subarray(0, lastLineFeed + 1));
    partial = false;
  } else {
    // Back off from continuation bytes (10xxxxxx) to a code point start.
    let cut = room;
    while (cut > 0 && ((bytes[cut] ?? 0) & 0xc0) === 0x80) {
      cut--;
    }
    kept = `${decoder.decode(bytes.subarray(0, cut))}\n`;
    partial = true;
  }
  const shown = countLines(kept);
  const total = countLines(text);
  const marker = partial
    ? `[Cut: this file is too long to read in full. Only the start of line 1 of ${total} is shown.]`
    : `[Cut: this file is too long to read in full. Lines 1 to ${shown} of ${total} are shown.]`;
  return { text: `${kept}${marker}\n`, truncated: true };
}

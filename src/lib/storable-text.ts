/**
 * Text as Postgres can store it: without the NUL character, which neither
 * `text` nor `jsonb` takes, and with half a surrogate pair replaced, which
 * `jsonb` refuses. Unhandled, either is a server error after the work of a
 * request was done. Pure, safe in the browser.
 */
export function storableText(text: string): string {
  return text.replaceAll("\0", "").toWellFormed();
}

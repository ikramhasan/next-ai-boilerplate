import { withoutKeys } from "./redact";

/*
 * What a session recording shows (AGENTS.md "Analytics"): the screen as the
 * user saw it, except secrets. Passwords and codes are masked by their
 * field, keys and tokens by their shape, addresses are left out, and
 * whatever else is secret sits inside `data-replay="hide"` (its text) or
 * `data-replay="block"` (a drawing: the element is left out). All of it in
 * the browser, before anything is sent.
 */

const stars = (text: string) => text.replace(/\S/g, "*");

function isHidden(element: Element): boolean {
  return element.closest('[data-replay="hide"]') !== null;
}

/** `data-rr-is-password`: the recorder's mark on one that was made readable. */
const SECRET_FIELD =
  "[type=password], [type=hidden], [data-rr-is-password], [autocomplete*=password], [autocomplete*=one-time-code]";

/** A line of an encoded key: nothing but its characters, at full width. */
const ENCODED_LINE = /^\s*[A-Za-z\d+/]{60,}={0,2}\s*$/;

/** Highlighted code splits a key across elements: its whole line decides. */
function isInKeyLine(element: Element): boolean {
  const line = element.closest("code > *")?.textContent;
  return (
    typeof line === "string" &&
    (ENCODED_LINE.test(line) || withoutKeys(line) !== line)
  );
}

/** Without its element nothing says a text is no secret, so it is masked. */
export function maskText(text: string, element?: Element | null): string {
  return element && !isHidden(element) && !isInKeyLine(element)
    ? withoutKeys(text)
    : stars(text);
}

/** What is in a field. Every character goes, spaces too: it may be a password. */
export function maskInput(text: string, element?: Element | null): string {
  return element && !isHidden(element) && !element.matches(SECRET_FIELD)
    ? withoutKeys(text)
    : "*".repeat(text.length);
}

/** Attributes that lay out or draw: never words. */
const DRAWING =
  /^(?:class|style|id|role|type|rel|dir|lang|tabindex|disabled|checked|open|hidden|xmlns.*|width|height|viewbox|d|x\d?|y\d?|cx|cy|r|rx|ry|dx|dy|points|transform|fill.*|stroke.*|clip-?path.*|mask|opacity|offset|stop-.*|gradient.*|preserveaspectratio|colspan|rowspan|rows|cols|media|as|crossorigin)$/i;
/** The recorder's own: where an element it leaves out sits, and its size. */
const BOX =
  /^rr_(?:width|height|left|top|position|transform|display|open_mode)$/;
/** Styles hang on these, so a secret field keeps them: never words. */
const STATE = /^(?:data|aria)-/i;
const STATE_VALUE =
  /^(?:|true|false|mixed|open|closed|on|off|active|inactive|checked|unchecked)$/;
/** Addresses carry ids and the tokens of links; `rr_*` can be a file. */
const ADDRESS =
  /^(?:(?:xlink:)?href|src|srcset|srcdoc|action|formaction|poster|ping|cite|nonce|rr_.*)$/i;
const ADDRESS_VALUE = /^\s*(?:\/|[a-z][a-z\d+.-]*:\/\/|(?:data|blob):)/i;

export function maskAttribute(
  name: string,
  value: string,
  element?: Element,
): string {
  if (DRAWING.test(name) || BOX.test(name)) {
    return value;
  }
  // The recorder puts a stylesheet's rules in `_cssText` in place of its
  // `href`: without them the recording has no styling at all.
  if (name === "_cssText" || name === "href") {
    return /^(?:LINK|STYLE)$/i.test(element?.tagName ?? "") ? value : "";
  }
  if (ADDRESS.test(name) || ADDRESS_VALUE.test(value)) {
    return "";
  }
  if (name === "data-slot" || name === "data-replay") {
    return value;
  }
  if (STATE.test(name) && STATE_VALUE.test(value)) {
    return value;
  }
  return name === "value"
    ? maskInput(value, element)
    : maskText(value, element);
}

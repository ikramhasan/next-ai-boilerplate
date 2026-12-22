/*
 * What a session recording shows (AGENTS.md "Analytics"). Everything is
 * masked in the browser, before anything is sent: text becomes asterisks
 * and words in attributes disappear. An element is readable only inside
 * one marked `data-replay="show"`, for text that is the same for every
 * user; `data-replay="hide"` masks again inside it. A new screen is
 * therefore masked until someone decides otherwise.
 */

function isShown(element: Element | null | undefined): boolean {
  return (
    element?.closest?.("[data-replay]")?.getAttribute("data-replay") === "show"
  );
}

export function maskText(text: string, element?: Element | null): string {
  return isShown(element) ? text : text.replace(/\S/g, "*");
}

/** Attributes that lay out or draw: never words. */
const DRAWING =
  /^(?:class|style|id|role|type|rel|dir|lang|tabindex|disabled|checked|open|hidden|xmlns.*|width|height|viewbox|d|x\d?|y\d?|cx|cy|r|rx|ry|dx|dy|points|transform|fill.*|stroke.*|clip-?path.*|mask|opacity|offset|stop-.*|gradient.*|preserveaspectratio|colspan|rowspan|rows|cols|media|as|crossorigin)$/i;
const STATE = /^(?:data|aria)-/i;
/** `true`, `open`, `side-bar`, `12`: a state's value, not a sentence. */
const STATE_VALUE =
  /^(?:|true|false|mixed|page|open|closed|on|off|active|inactive|left|right|top|bottom|start|end|center|horizontal|vertical|expanded|collapsed|checked|unchecked|\d{1,4}(?:\.\d+)?)$/;
const WORDS =
  /^aria-(?:label|description|valuetext|roledescription|placeholder)$/i;

export function maskAttribute(
  name: string,
  value: string,
  element?: Element,
): string {
  if (DRAWING.test(name)) {
    return value;
  }
  // Stylesheets load by it; every other link can carry an id or a token.
  if (name === "href" && element?.tagName === "LINK") {
    return value;
  }
  if (name === "data-replay" || name === "data-slot") {
    return value;
  }
  if (STATE.test(name) && !WORDS.test(name) && STATE_VALUE.test(value)) {
    return value;
  }
  return isShown(element) && WORDS.test(name) ? value : "";
}

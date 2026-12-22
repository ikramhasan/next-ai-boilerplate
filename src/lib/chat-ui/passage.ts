/*
 * A passage of a message: a selection turned into something that can be
 * kept (offsets in the message's text, and the words to quote), and back
 * into a DOM range to highlight and point at.
 *
 * Only text inside `[data-quotable]` counts, so what a message shows around
 * its words (activity rows, the footer, notices) is never quoted and never
 * moves the offsets when it opens or closes. The DOM is only read: React
 * owns it, and replaces its nodes as an answer streams, so a range is looked
 * up again rather than kept.
 */

export interface Passage {
  messageId: string;
  /** Where it starts in the message's quotable text. */
  start: number;
  /** The text exactly as it stands in the DOM, to find it again. */
  raw: string;
  /** The words as quoted: paragraphs and lines apart. */
  quote: string;
}

const MESSAGE = "[data-message-id]";
const QUOTABLE = "[data-quotable]";
/** Controls, labels and drawings inside an answer: not its words. */
const NOT_WORDS =
  "button, svg, style, script, [data-slot='code-block-header'], [role='status']";
const BLOCK =
  "p, li, h1, h2, h3, h4, h5, h6, pre, blockquote, td, th, div, [data-slot='code-block-line']";
/** Blocks that sit on consecutive lines, without a blank line between. */
const LINE = "li, tr, [data-slot='code-block-line']";
const LINES = "ul, ol, table, pre";
const KEEPS_SPACE = "pre, [data-quotable='text']";
/** Whitespace between tags of these is only the source's formatting. */
const CONTAINER =
  "ul, ol, table, thead, tbody, tr, blockquote, div:not([data-quotable='text'], [data-quotable='text'] *)";

function wordsOf(message: Element): Text[] {
  const nodes: Text[] = [];
  for (const root of message.querySelectorAll(QUOTABLE)) {
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (node) => {
        if (node instanceof Text) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return (node as Element).matches(NOT_WORDS)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    );
    while (walker.nextNode()) {
      nodes.push(walker.currentNode as Text);
    }
  }
  return nodes;
}

interface Slice {
  node: Text;
  from: number;
  to: number;
}

/** The part of `node` inside `range`. */
function sliceOf(node: Text, range: Range): Slice | null {
  if (!range.intersectsNode(node)) {
    return null;
  }
  const from = node === range.startContainer ? range.startOffset : 0;
  const to = node === range.endContainer ? range.endOffset : node.length;
  return to > from ? { node, from, to } : null;
}

/** What goes between two blocks of a quote. */
function separator(previous: Element, next: Element): string {
  const before = previous.closest(LINE);
  const after = next.closest(LINE);
  const list = before?.closest(LINES);
  const other = after?.closest(LINES);
  // Lines of one list, table or code block (or of a list inside it).
  if (
    !(
      before &&
      after &&
      list &&
      other &&
      (list.contains(other) || other.contains(list))
    )
  ) {
    return "\n\n";
  }
  return before === after && after.matches("tr") ? " | " : "\n";
}

/**
 * A formula is drawn twice (for the eye and for screen readers): quoted as
 * its source.
 */
function formulaOf(math: Element, fallback: string): string {
  const source = math.querySelector("annotation")?.textContent?.trim();
  return `$${source ?? fallback}$`;
}

/** A slice's words; null for whitespace that is only the source's layout. */
function wordsIn(slice: Slice, parent: Element): string | null {
  const text = textOf(slice);
  if (parent.closest(KEEPS_SPACE)) {
    return text;
  }
  return !text.trim() && parent.matches(CONTAINER)
    ? null
    : text.replace(/\s+/g, " ");
}

/** The slices' words, laid out as text. */
function quoteOf(slices: readonly Slice[]): string {
  let quote = "";
  let block: Element | null = null;
  let formula: Element | null = null;
  for (const slice of slices) {
    const parent = slice.node.parentElement;
    const math = parent?.closest(".katex") ?? null;
    if (!parent || (math && math === formula)) {
      continue;
    }
    const text = math ? formulaOf(math, textOf(slice)) : wordsIn(slice, parent);
    if (text === null) {
      continue;
    }
    formula = math;
    const own = parent.closest(BLOCK);
    if (block && own && own !== block && quote) {
      quote = quote.trimEnd() + separator(block, own);
    }
    block = own ?? block;
    quote += text;
  }
  return quote.trim();
}

/** The slices without the blank text at either end. */
function trimmed(slices: readonly Slice[]): Slice[] {
  const kept = [...slices];
  while (kept[0] && !textOf(kept[0]).trim()) {
    kept.shift();
  }
  for (let last = kept.at(-1); last; last = kept.at(-1)) {
    if (textOf(last).trim()) {
      break;
    }
    kept.pop();
  }
  const first = kept[0];
  if (first) {
    const text = textOf(first);
    kept[0] = {
      ...first,
      from: first.from + text.length - text.trimStart().length,
    };
  }
  const last = kept.at(-1);
  if (last) {
    const text = textOf(last);
    kept[kept.length - 1] = {
      ...last,
      to: last.to - (text.length - text.trimEnd().length),
    };
  }
  return kept;
}

function textOf({ node, from, to }: Slice): string {
  return node.data.slice(from, to);
}

/** The selected words of one message. */
function passageIn(message: Element, range: Range): Passage | null {
  const messageId = message.getAttribute("data-message-id");
  if (!(messageId && range.intersectsNode(message))) {
    return null;
  }
  const nodes = wordsOf(message);
  const slices = trimmed(nodes.flatMap((node) => sliceOf(node, range) ?? []));
  const first = slices[0];
  if (!first) {
    return null;
  }
  const before = nodes.slice(0, nodes.indexOf(first.node));
  return {
    messageId,
    start: before.reduce((sum, node) => sum + node.length, first.from),
    raw: slices.map(textOf).join(""),
    quote: quoteOf(slices),
  };
}

/**
 * The passage a selection holds, when it is words of exactly one message
 * under `root`. A selection dragged a little past them (a triple click ends
 * at the start of what follows) is cut to those words.
 */
export function passageOf(range: Range, root: Element): Passage | null {
  const common = range.commonAncestorContainer;
  if (range.collapsed || !root.contains(common)) {
    return null;
  }
  const around = common instanceof Element ? common : common.parentElement;
  const single = around?.closest(MESSAGE);
  const messages = single ? [single] : [...root.querySelectorAll(MESSAGE)];
  const passages = messages.flatMap(
    (message) => passageIn(message, range) ?? [],
  );
  const [passage] = passages;
  return passages.length === 1 && passage?.quote ? passage : null;
}

/** The occurrence of `raw` nearest to where it was. */
function nearest(text: string, raw: string, start: number): number {
  let best = -1;
  for (
    let index = text.indexOf(raw);
    index >= 0;
    index = text.indexOf(raw, index + 1)
  ) {
    if (best >= 0 && Math.abs(index - start) >= Math.abs(best - start)) {
      break;
    }
    best = index;
  }
  return best;
}

/** Where the passage is now; null while its message is not mounted. */
export function rangeOf(
  passage: Pick<Passage, "messageId" | "start" | "raw">,
  root: Element,
): Range | null {
  const message = root.querySelector(
    `[data-message-id="${CSS.escape(passage.messageId)}"]`,
  );
  if (!(message && passage.raw)) {
    return null;
  }
  const nodes = wordsOf(message);
  const text = nodes.map((node) => node.data).join("");
  const start = text.startsWith(passage.raw, passage.start)
    ? passage.start
    : nearest(text, passage.raw, passage.start);
  if (start < 0) {
    return null;
  }
  const end = start + passage.raw.length;
  const range = document.createRange();
  let offset = 0;
  for (const node of nodes) {
    const next = offset + node.length;
    if (start >= offset && start < next) {
      range.setStart(node, start - offset);
    }
    if (end > offset && end <= next) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = next;
  }
  return null;
}

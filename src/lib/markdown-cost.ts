/*
 * Whether a Markdown text is safe to parse where others are waiting: on the
 * server (a chat's first render, a public share, an export) one parse holds
 * the event loop for everyone.
 *
 * The parser's work grows with the square of the emphasis marks (`*`, `_`,
 * `~`), the backticks and the closing brackets in one block and of the blocks
 * in the whole text, it looks through the rest of
 * the block for the end of every `<!--`, `<?` or link destination that has
 * none, and it nests a call per container (`>`, a list marker) at the start of
 * a line. A few kilobytes
 * written for the purpose take seconds or overflow the stack; an answer
 * anyone would write is thousands of times below these limits. Whoever asks
 * shows a refused text as it was written.
 *
 * Pure, one pass over the text, safe in the browser.
 */

/** The most work one text may ask for (about 0.1 s on a laptop). */
const MAX_COST = 3_000_000;
/** Closing brackets are about this much cheaper than emphasis marks. */
const BRACKET_DISCOUNT = 4;
/** Containers opened at the start of one line. */
const MAX_LINE_NESTING = 100;

/** Characters looked through for an end, next to one pair of marks. */
const SCAN_DISCOUNT = 2;

// A run is of one character: `*~*~` is four.
const MARKS = /\*+|_+|~+|`+/g;
/** A heading's underline, which closes a block at every line it is on. */
const UNDERLINE = /^ {0,3}=+[ \t]*$/;
/** A quote or a list item, which opens one. */
const ITEM = /^[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$))/;
/** Blocks are about this much cheaper than emphasis marks. */
const BLOCK_DISCOUNT = 4;
/** What the parser looks for the end of; a link closed at once costs nothing. */
const OPENERS = /<[!?]|\]\((?![^()\s]{0,2048}\))/g;
const CONTAINER = /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]))/y;

function countOf(line: string, char: string): number {
  let count = 0;
  for (
    let index = line.indexOf(char);
    index !== -1;
    index = line.indexOf(char, index + 1)
  ) {
    count++;
  }
  return count;
}

function nestsTooDeep(line: string): boolean {
  CONTAINER.lastIndex = 0;
  let depth = 0;
  while (CONTAINER.test(line)) {
    depth++;
    if (depth > MAX_LINE_NESTING) {
      return true;
    }
  }
  return false;
}

const DELIMITER_ROW =
  /^[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)*[ \t]*(?::?-+:?)?[ \t]*$/;

/**
 * Whether two lines begin a table: its cells are parsed one by one, so its
 * rows do not add up. Only the plain form (as many bars in both, none of them
 * escaped or in code); anything else counts as one block, never less.
 */
function beginsTable(header: string, delimiter: string): boolean {
  const bars = countOf(header, "|");
  return (
    bars > 0 &&
    !/[\\`]/.test(header) &&
    countOf(delimiter, "|") === bars &&
    DELIMITER_ROW.test(delimiter)
  );
}

/** What the block being read holds so far. */
interface Block {
  marks: number;
  brackets: number;
  /** Marks looked for the other end of: an unclosed opener, a stray `]`. */
  openers: number;
  /** `[` still open. */
  open: number;
  chars: number;
}

const EMPTY: Block = { marks: 0, brackets: 0, openers: 0, open: 0, chars: 0 };

/** The `]` of a line that close nothing, and the `[` open after it. */
function strayBrackets(line: string, openBefore: number) {
  let open = openBefore;
  let stray = 0;
  for (const [bracket] of line.matchAll(/[[\]]/g)) {
    if (bracket === "[") {
      open++;
    } else if (open > 0) {
      open--;
    } else {
      stray++;
    }
  }
  return { open, stray };
}

function withLine(block: Block, line: string): Block {
  const { open, stray } = strayBrackets(line, block.open);
  return {
    open,
    marks: block.marks + (line.match(MARKS)?.length ?? 0),
    brackets: block.brackets + countOf(line, "]"),
    openers: block.openers + stray + (line.match(OPENERS)?.length ?? 0),
    chars: block.chars + line.length,
  };
}

function costOf({ marks, brackets, openers, chars }: Block): number {
  return (
    marks ** 2 +
    brackets ** 2 / BRACKET_DISCOUNT +
    (openers * chars) / SCAN_DISCOUNT
  );
}

const FENCE = /^(`{3,})[^`]*$|^(~{3,})/;
/** Raw HTML and math may hold a fence that is none. */
const HOLDS_ANYTHING = /^ {0,3}(?:<|\$\$)/;

/**
 * The lines of a text the parser reads as Markdown: those of fenced code are
 * left out. Only fences at the very start of a line, which no list or quote
 * can hold, and none after raw HTML or math: a line is left out only when
 * the parser surely leaves it out too.
 */
function* parsedLines(markdown: string): Generator<string> {
  let fence: string | null = null;
  let trusted = true;
  let at = 0;
  while (at <= markdown.length) {
    const newline = markdown.indexOf("\n", at);
    const end = newline === -1 ? markdown.length : newline;
    const line = markdown.slice(at, end);
    at = end + 1;
    if (fence !== null) {
      const closing = line.trim();
      if (
        closing.length >= fence.length &&
        closing === (fence[0] ?? "").repeat(closing.length)
      ) {
        fence = null;
      }
      continue;
    }
    trusted &&= !HOLDS_ANYTHING.test(line);
    const opened = trusted ? FENCE.exec(line) : null;
    fence = opened?.[1] ?? opened?.[2] ?? null;
    // A fence ends the block before it.
    yield fence === null ? line : "";
  }
}

export function isMarkdownTooCostly(markdown: string): boolean {
  let cost = 0;
  let block = EMPTY;
  let header: string | null = null;
  let lines = 0;
  let table = false;
  let openings = 0;
  for (const line of parsedLines(markdown)) {
    if (line.trim() === "") {
      cost += costOf(block);
      block = EMPTY;
      lines = 0;
      table = false;
      continue;
    }
    if (nestsTooDeep(line)) {
      return true;
    }
    lines++;
    if (lines === 1 || UNDERLINE.test(line) || ITEM.test(line)) {
      openings++;
    }
    if (lines === 1) {
      header = line;
    } else if (lines === 2) {
      table = beginsTable(header ?? "", line);
    }
    if (table) {
      cost += costOf(block);
      block = EMPTY;
    }
    block = withLine(block, line);
  }
  return cost + costOf(block) + openings ** 2 / BLOCK_DISCOUNT > MAX_COST;
}

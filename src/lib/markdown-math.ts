/*
 * Math delimiters, normalized for remark-math before an answer is rendered
 * (`src/components/ui/markdown.tsx`).
 *
 * remark-math reads `$$…$$`: on lines of their own it is a display block,
 * inside a line it is inline math. Models also write LaTeX's own
 * delimiters, `\(…\)` (inline) and `\[…\]` (display), which Markdown would
 * otherwise read as escaped brackets and print without their backslashes.
 * And a lone `$$…$$` line, which models mean as a display equation, is
 * inline math to remark-math. This rewrites all three to the form that
 * renders as meant:
 *
 * - `\(x\)` → `$$x$$` (inline)
 * - `\[x\]` → a `$$` block when it fills its lines, else `$$x$$` (inline)
 * - a line that is only `$$x$$` → a `$$` block
 *
 * The text is parsed with the renderer's own Markdown extensions first, and
 * only text outside code (fenced, indented, inline), math, HTML, images,
 * definitions and link destinations is rewritten, inside lists and block
 * quotes too. An inline candidate must look like math: `\[1\]`, `arr\[0\]`
 * and `find . \( -name a \)` stay text. Single dollars are never math
 * (`$5`). Only the text passed to the renderer changes; stored messages
 * never do.
 *
 * The renderer calls `normalizeMathBlocks` on every streamed update: it
 * splits the answer into Streamdown's blocks and remembers each finished
 * one, so only the block still growing is parsed again.
 */

import { createMathPlugin } from "@streamdown/math";
import type { Nodes } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { parseMarkdownIntoBlocks } from "streamdown";
import { unified } from "unified";

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  // A `[plugin, options]` tuple: wrapped in a list so `use` reads it as one.
  .use([createMathPlugin().remarkPlugin]);

const MAY_HAVE_MATH = /\\[([]|\$\$/;

/** Nodes whose source is never rewritten. */
const OPAQUE = new Set([
  "code",
  "inlineCode",
  "math",
  "html",
  "image",
  "imageReference",
  "definition",
]);

/** What may precede a display block on its line: quote markers, a list marker. */
const LINE_PREFIX = /^((?:[ \t]*>)*[ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+)?$/;
/** What may follow a display block on its line. */
const LINE_SUFFIX = /^[ \t]*[.,;:!?]?[ \t]*$/;
const BLANK_LINE = /\n[ \t>]*\n/;
/** How far a display block may reach (bounds the work for an unclosed `\[`). */
const MAX_DISPLAY_CHARS = 4000;
/** The same for an inline span (an unclosed `\(`, over and over). */
const MAX_INLINE_CHARS = 1000;

interface Edit {
  text: string;
  end: number;
}

interface Collected {
  /** Source ranges left exactly as written, in document order. */
  opaque: [number, number][];
  /** Starts of inline `$$…$$` that fill their lines. */
  lone: Set<number>;
}

/** Normalized blocks by their source; cleared when it grows past the cap. */
const blockCache = new Map<string, string>();
const MAX_CACHED_BLOCKS = 2000;

/** Streamdown's blocks of `markdown`, each normalized (its `parseMarkdownIntoBlocksFn`). */
export function normalizeMathBlocks(markdown: string): string[] {
  return parseMarkdownIntoBlocks(markdown).map((block) => {
    if (!MAY_HAVE_MATH.test(block)) {
      return block;
    }
    let normalized = blockCache.get(block);
    if (normalized === undefined) {
      normalized = normalizeMathDelimiters(block);
      if (blockCache.size >= MAX_CACHED_BLOCKS) {
        blockCache.clear();
      }
      blockCache.set(block, normalized);
    }
    return normalized;
  });
}

export function normalizeMathDelimiters(markdown: string): string {
  if (!MAY_HAVE_MATH.test(markdown)) {
    return markdown;
  }
  const source = markdown.replace(/\r\n?/g, "\n");
  const collected: Collected = { opaque: [], lone: new Set() };
  collect(parser.parse(source), source, collected);

  let result = "";
  let at = 0;
  for (const [from, to] of collected.opaque) {
    if (from < at) {
      continue;
    }
    result += rewriteText(source, at, from);
    if (collected.lone.has(from)) {
      let dollars = 0;
      while (source[from + dollars] === "$") {
        dollars++;
      }
      const edit = displayBlock(source, from, dollars, to - dollars, dollars);
      result += edit.text;
      at = edit.end;
    } else {
      result += source.slice(from, to);
      at = to;
    }
  }
  return result + rewriteText(source, at, source.length);
}

function collect(node: Nodes, source: string, out: Collected) {
  const from = node.position?.start.offset;
  const to = node.position?.end.offset;
  if (from !== undefined && to !== undefined) {
    if (claim(node, from, to, source, out)) {
      return;
    }
  }
  if ("children" in node) {
    for (const child of node.children) {
      collect(child, source, out);
    }
  }
}

/** Records what of `node` stays as written; true once it is fully handled. */
function claim(
  node: Nodes,
  from: number,
  to: number,
  source: string,
  out: Collected,
): boolean {
  // `math` and `inlineMath` come from remark-math, outside mdast's types.
  const type: string = node.type;
  if (OPAQUE.has(type)) {
    out.opaque.push([from, to]);
    return true;
  }
  if (type === "inlineMath") {
    out.opaque.push([from, to]);
    if (source.startsWith("$$", from) && fillsLines(source, from, to)) {
      out.lone.add(from);
    }
    return true;
  }
  if (node.type !== "link") {
    return false;
  }
  const textEnd = node.children.at(-1)?.position?.end.offset;
  if (source[from] !== "[" || textEnd === undefined) {
    // An autolink: all of it is the address.
    out.opaque.push([from, to]);
    return true;
  }
  // The link's text is read on; its `](destination "title")` is not.
  for (const child of node.children) {
    collect(child, source, out);
  }
  out.opaque.push([textEnd, to]);
  return true;
}

function lineStart(source: string, index: number): number {
  return source.lastIndexOf("\n", index - 1) + 1;
}

function lineEnd(source: string, index: number): number {
  const end = source.indexOf("\n", index);
  return end === -1 ? source.length : end;
}

/** Whether `from…to` is alone on its line(s), but for container markers. */
function fillsLines(source: string, from: number, to: number): boolean {
  return (
    LINE_PREFIX.test(source.slice(lineStart(source, from), from)) &&
    LINE_SUFFIX.test(source.slice(to, lineEnd(source, to)))
  );
}

/** Rewrites `\(…\)` and `\[…\]` in `source[from…to]`, plain text only. */
function rewriteText(source: string, from: number, to: number): string {
  let result = "";
  let at = from;
  let index = source.indexOf("\\", from);
  while (index !== -1 && index < to - 1) {
    const next = source[index + 1];
    let edit: Edit | null = null;
    if (next === "(") {
      edit = inline(source, index, to, ")");
    } else if (next === "[") {
      edit = bracket(source, index, to);
    }
    if (edit) {
      result += source.slice(at, index) + edit.text;
      at = edit.end;
      index = source.indexOf("\\", edit.end);
      continue;
    }
    // `\\` is an escaped backslash: what follows it is no delimiter.
    index = source.indexOf("\\", next === "\\" ? index + 2 : index + 1);
  }
  return result + source.slice(at, to);
}

/** The next unescaped `\` + `closer` in `source[from…to]`, or -1. */
function findClose(
  source: string,
  from: number,
  to: number,
  closer: string,
): number {
  let index = source.indexOf("\\", from);
  while (index !== -1 && index < to - 1) {
    const next = source[index + 1];
    if (next === closer) {
      return index;
    }
    index = source.indexOf("\\", next === "\\" ? index + 2 : index + 1);
  }
  return -1;
}

function bracket(source: string, open: number, to: number): Edit | null {
  if (LINE_PREFIX.test(source.slice(lineStart(source, open), open))) {
    const window = source.slice(open, Math.min(to, open + MAX_DISPLAY_CHARS));
    const blank = BLANK_LINE.exec(window);
    const limit = open + (blank ? blank.index : window.length);
    const close = findClose(source, open + 2, limit, "]");
    if (
      close !== -1 &&
      LINE_SUFFIX.test(source.slice(close + 2, lineEnd(source, close)))
    ) {
      const body = source.slice(open + 2, close);
      if (body.includes("\n") || looksLikeMath(body)) {
        return displayBlock(source, open, 2, close, 2);
      }
    }
  }
  return inline(source, open, to, "]");
}

/** `\(x\)` or an in-line `\[x\]` as `$$x$$`, when it reads as math. */
function inline(
  source: string,
  open: number,
  to: number,
  closer: string,
): Edit | null {
  // `arr\[0\]`, `C:\[temp\]`: an index or a path, not math.
  if (/[\p{L}\p{N}_:]/u.test(source[open - 1] ?? "")) {
    return null;
  }
  const close = findClose(
    source,
    open + 2,
    Math.min(to, lineEnd(source, open), open + MAX_INLINE_CHARS),
    closer,
  );
  if (close === -1) {
    return null;
  }
  const body = source.slice(open + 2, close);
  return looksLikeMath(body) ? { text: `$$${body}$$`, end: close + 2 } : null;
}

/**
 * Whether a short span reads as math rather than escaped punctuation: a
 * command, an operator or a bracket, an operator next to a digit, or a lone
 * variable. `\[1\]`, `\[citation needed\]` and `\( -name a \)` do not.
 */
function looksLikeMath(body: string): boolean {
  const text = body.trim();
  if (text === "" || text.includes("$$")) {
    return false;
  }
  return (
    /[\\^_=+<>{}()|]/.test(text) ||
    (/\d/.test(text) && /[-*/]/.test(text)) ||
    /^\p{L}[\p{L}\p{N}']?$/u.test(text)
  );
}

/**
 * `source[open…close + closeLength]` as a `$$` block on lines of its own,
 * each line carrying the block quote and list indentation of the first.
 */
function displayBlock(
  source: string,
  open: number,
  openLength: number,
  close: number,
  closeLength: number,
): Edit {
  const prefix = LINE_PREFIX.exec(source.slice(lineStart(source, open), open));
  const quote = prefix?.[1] ?? "";
  const indent = quote + " ".repeat(prefix?.[2]?.length ?? 0);
  const quoteMarkers = new RegExp(
    `^(?:[ \\t]*>){0,${quote.split(">").length - 1}}`,
  );
  const lines = source
    .slice(open + openLength, close)
    .split("\n")
    .map((line, index) =>
      (index === 0 ? line : line.replace(quoteMarkers, "")).trim(),
    )
    .filter((line) => line !== "");
  const body = lines.map((line) => `${indent}${line}\n`).join("");
  return {
    text: `$$\n${body}${indent}$$`,
    end: lineEnd(source, close + closeLength),
  };
}

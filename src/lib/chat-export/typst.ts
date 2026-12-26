import type {
  AlignType,
  List,
  ListItem,
  Nodes,
  PhrasingContent,
  RootContent,
  Table,
} from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { messageSegments } from "@/lib/chat-ui/reply-format";
import { isMarkdownTooCostly } from "@/lib/markdown-cost";
import { type ExportMessage, hasContent } from "./model";

/*
 * A chat as a Typst document for the PDF export. Pure: the route reads the
 * chat into `ExportMessage`s and passes the words; `pdf.ts` compiles the
 * result with the template (`typst/chat-export.typ`).
 *
 * Everything is written in Typst's code mode: the only things that come
 * from the chat are string literals (`typstString`), so nothing a message
 * says can become markup or code. Answers are Markdown and are parsed
 * (CommonMark + GFM, as the chat renders them) into calls of Typst's own
 * elements; anything without a counterpart becomes its text. User messages
 * are plain text, as the chat shows them.
 */

/** A Typst string literal holding `text` exactly. */
export function typstString(text: string): string {
  let out = '"';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\") {
      out += "\\\\";
    } else if (char === '"') {
      out += '\\"';
    } else if (char === "\n") {
      out += "\\n";
    } else if (char === "\t") {
      out += "\\t";
    } else if (code < 0x20 || code === 0x7f) {
      // Other control characters have no place in a document.
    } else {
      out += char;
    }
  }
  return `${out}"`;
}

/** Runs without a break opportunity longer than this get some. */
const MAX_UNBROKEN = 30;
const BREAK_EVERY = 20;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * `text` with a zero-width space every few characters inside very long
 * words (a hash, a long URL), so a line can break there instead of running
 * off the page. Whole characters only: never inside a cluster.
 */
export function breakLongWords(text: string): string {
  return text.replace(
    new RegExp(`[^\\s\u200b]{${MAX_UNBROKEN + 1},}`, "gu"),
    (word) => {
      let out = "";
      let count = 0;
      for (const { segment } of graphemes.segment(word)) {
        if (count > 0 && count % BREAK_EVERY === 0) {
          out += "\u200b";
        }
        out += segment;
        count += 1;
      }
      return out;
    },
  );
}

/** Text for the page: a string literal, long words breakable. */
function textLiteral(text: string): string {
  return typstString(breakLongWords(text));
}

/** Content from a list of code expressions (`[]` when empty). */
function sequence(expressions: readonly string[]): string {
  const parts = expressions.filter((expression) => expression !== "");
  if (parts.length === 0) {
    return "[]";
  }
  if (parts.length === 1) {
    return parts[0] ?? "[]";
  }
  return `{ ${parts.join("; ")} }`;
}

// --- Markdown ------------------------------------------------------------------------

/**
 * Deeper structure than this is written as plain text: Typst limits how
 * deeply calls nest, and no answer needs more.
 */
const MAX_DEPTH = 24;

const SAFE_URL = /^(https?:|mailto:)/i;
const LANGUAGE = /^[a-z0-9][a-z0-9+#._-]{0,19}$/i;

/** The plain text of a node and its children. */
function plainText(node: Nodes): string {
  if ("value" in node && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "image") {
    return node.alt ?? "";
  }
  if (node.type === "break") {
    return "\n";
  }
  if ("children" in node) {
    const separator =
      node.type === "root" ||
      node.type === "list" ||
      node.type === "listItem" ||
      node.type === "blockquote" ||
      node.type === "table" ||
      node.type === "tableRow"
        ? "\n"
        : "";
    return (node.children as Nodes[]).map(plainText).join(separator);
  }
  return "";
}

function phrasing(nodes: readonly PhrasingContent[], depth: number): string {
  return sequence(nodes.map((node) => inlineNode(node, depth + 1)));
}

function inlineNode(node: PhrasingContent, depth: number): string {
  if (depth > MAX_DEPTH) {
    return textLiteral(plainText(node));
  }
  switch (node.type) {
    case "text":
      // A soft line break inside a paragraph reads as a space.
      return textLiteral(node.value.replace(/\s*\n\s*/g, " "));
    case "strong":
      return `strong(${phrasing(node.children, depth)})`;
    case "emphasis":
      return `emph(${phrasing(node.children, depth)})`;
    case "delete":
      return `strike(${phrasing(node.children, depth)})`;
    case "inlineCode":
      return `raw(${textLiteral(node.value)})`;
    case "break":
      return "linebreak()";
    case "link": {
      const body = phrasing(node.children, depth);
      return SAFE_URL.test(node.url)
        ? `link(${typstString(node.url)}, ${body})`
        : body;
    }
    case "image":
      return SAFE_URL.test(node.url)
        ? `link(${typstString(node.url)}, ${textLiteral(node.alt || node.url)})`
        : textLiteral(node.alt ?? "");
    case "footnoteReference":
      return `super(${typstString(node.label ?? node.identifier)})`;
    default:
      // html, references and anything newer: their text, as written.
      return textLiteral(plainText(node));
  }
}

function listItemBody(item: ListItem, depth: number): string {
  const parts: string[] = [];
  for (const [index, child] of item.children.entries()) {
    if (child.type === "paragraph") {
      if (index > 0 && item.children[index - 1]?.type === "paragraph") {
        parts.push("parbreak()");
      }
      parts.push(phrasing(child.children, depth));
    } else {
      parts.push(blockNode(child, depth + 1));
    }
  }
  return sequence(parts);
}

function listNode(node: List, depth: number): string {
  if (
    node.children.length > 0 &&
    node.children.every((item) => typeof item.checked === "boolean")
  ) {
    const items = node.children.map(
      (item) =>
        `(${item.checked ? "true" : "false"}, ${listItemBody(item, depth)})`,
    );
    return `tasks(${items.join(", ")})`;
  }
  const items = node.children.map((item) => listItemBody(item, depth));
  const tight = node.spread ? "false" : "true";
  if (node.ordered) {
    const start = Number.isSafeInteger(node.start)
      ? Math.max(0, node.start ?? 1)
      : 1;
    return `enum(tight: ${tight}, start: ${start}, ${items.join(", ")})`;
  }
  return `list(tight: ${tight}, ${items.join(", ")})`;
}

function alignOf(align: AlignType | undefined): string {
  return align === "center" || align === "right" ? align : "left";
}

/**
 * Cells a table may have once its short rows are filled up; a wide header
 * over many one-cell rows would otherwise grow a small answer into a
 * document of hundreds of megabytes.
 */
const MAX_TABLE_CELLS = 20_000;

function tableNode(node: Table, depth: number): string {
  const columns = node.children.reduce(
    (most, row) => Math.max(most, row.children.length),
    1,
  );
  if (columns * node.children.length > MAX_TABLE_CELLS) {
    return `par(${textLiteral(plainText(node))})`;
  }
  const cell = (row: number, column: number) => {
    const found = node.children[row]?.children[column];
    return found ? phrasing(found.children, depth) : "[]";
  };
  const rows = node.children.map((_, row) =>
    Array.from({ length: columns }, (_unused, column) => cell(row, column)),
  );
  const [header, ...body] = rows;
  const align = Array.from({ length: columns }, (_, column) =>
    alignOf(node.align?.[column] ?? undefined),
  );
  return (
    `table(columns: ${columns}, align: (${align.join(", ")},), ` +
    `table.header(${(header ?? []).join(", ")}), ` +
    `${body.flat().join(", ")})`
  );
}

function blockNode(node: RootContent, depth: number): string {
  if (depth > MAX_DEPTH) {
    return `par(${textLiteral(plainText(node))})`;
  }
  switch (node.type) {
    case "paragraph":
      return `par(${phrasing(node.children, depth)})`;
    case "heading":
      return `heading(level: ${Math.min(node.depth, 4)}, outlined: false, ${phrasing(node.children, depth)})`;
    case "thematicBreak":
      return "rule()";
    case "blockquote":
      return `quote(block: true, ${blocks(node.children, depth + 1)})`;
    case "list":
      return listNode(node, depth + 1);
    case "code": {
      const lang =
        node.lang && LANGUAGE.test(node.lang)
          ? typstString(node.lang.toLowerCase())
          : "none";
      return `raw(block: true, lang: ${lang}, ${textLiteral(node.value)})`;
    }
    case "table":
      return tableNode(node, depth + 1);
    case "html":
      return `par(${textLiteral(node.value)})`;
    case "definition":
      // Link reference definitions show nothing.
      return "";
    case "footnoteDefinition": {
      // The mark, then the note's first paragraph on the same line.
      const mark = `super(${typstString(node.label ?? node.identifier)})`;
      const [first, ...rest] = node.children;
      const lead =
        first?.type === "paragraph"
          ? `par(${sequence([mark, '" "', phrasing(first.children, depth)])})`
          : `par(${mark})`;
      const others = first?.type === "paragraph" ? rest : node.children;
      return sequence([
        lead,
        ...others.map((child) => blockNode(child, depth + 1)),
      ]);
    }
    default:
      return `par(${textLiteral(plainText(node))})`;
  }
}

function blocks(nodes: readonly RootContent[], depth: number): string {
  return sequence(nodes.map((node) => blockNode(node, depth)));
}

/** An answer's Markdown as a Typst content expression. */
export function markdownToTypst(markdown: string): string {
  if (isMarkdownTooCostly(markdown)) {
    return plainTextToTypst(markdown);
  }
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  return blocks(tree.children, 0);
}

/**
 * A user's message as the chat shows it: plain text, a blank line between
 * paragraphs, line breaks kept, and its quotes (the passages it replies to).
 */
export function plainTextToTypst(text: string): string {
  return sequence(
    messageSegments(text).map((segment) => {
      const body = paragraphsToTypst(segment.text);
      return segment.kind === "quote" ? `quote(block: true, ${body})` : body;
    }),
  );
}

function paragraphsToTypst(text: string): string {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `par(${sequence(
          paragraph
            .split("\n")
            .flatMap((line, index) =>
              index === 0
                ? [textLiteral(line)]
                : ["linebreak()", textLiteral(line)],
            ),
        )})`,
    );
  return sequence(paragraphs);
}

// --- The document ---------------------------------------------------------------

export interface TypstLabels {
  /** Above the title ("Conversation"). */
  kicker: string;
  /** Shown when the chat has no title yet. */
  untitled: string;
  assistant: string;
  /** A file without a name. */
  file: string;
  questions: string;
  skipped: string;
  sources: string;
  stopped: string;
  /** "Page {current} of {total}" with those two placeholders. */
  pageLabel: string;
}

export interface TypstChat {
  appName: string;
  /** The app's address, as a link in the header. */
  appUrl: string;
  title: string | null;
  userName: string;
  /** Lines under the title (user, start date, message count). */
  meta: readonly string[];
  /** The footer's "Exported …" line. */
  exported: string;
  /** The digits 0-9 of the viewer's language, or null for 0-9 as is. */
  digits: readonly string[] | null;
  /** The viewer's language (ISO 639-1), for hyphenation and quotes. */
  lang: string;
  messages: readonly ExportMessage[];
  /** A message's time, as the reader expects it. */
  formatTime: (date: Date) => string;
  /** A model id's display name, or null. */
  modelName: (id: string) => string | null;
}

/** Up to two letters for the user's avatar: first and last word's first. */
export function initialsOf(name: string): string {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const first = (word: string) =>
    segmenter.segment(word)[Symbol.iterator]().next().value?.segment ?? "";
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? first(words[0] ?? "") + first(words.at(-1) ?? "")
      : first(words[0] ?? "");
  return letters.toLocaleUpperCase() || "?";
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function attachmentsCall(message: ExportMessage, labels: TypstLabels): string {
  if (message.attachments.length === 0) {
    return "none";
  }
  const files = message.attachments.map(
    (file) =>
      `(${textLiteral(file.name ?? labels.file)}, ${file.kind ? typstString(file.kind) : "none"})`,
  );
  return `attachments(${files.join(", ")},)`;
}

function assistantBody(message: ExportMessage, labels: TypstLabels): string {
  const parts: string[] = [];
  if (message.text) {
    parts.push(markdownToTypst(message.text));
  }
  for (const answers of message.questions) {
    const items = answers.map(
      ({ question, answer }) =>
        `(question: ${textLiteral(question)}, answer: ${answer === null ? "none" : textLiteral(answer)})`,
    );
    parts.push(
      `questions(label: ${typstString(labels.questions)}, skipped: ${typstString(labels.skipped)}, ${items.join(", ")},)`,
    );
  }
  if (message.sources.length > 0) {
    const items = message.sources.map(
      (source) =>
        `(title: ${textLiteral(source.title || source.site)}, site: ${typstString(source.site)}, url: ${typstString(source.url)})`,
    );
    parts.push(
      `sources(label: ${typstString(labels.sources)}, ${items.join(", ")},)`,
    );
  }
  if (message.ending?.kind === "stopped") {
    parts.push(`stopped-notice(${typstString(labels.stopped)})`);
  } else if (message.ending?.kind === "error") {
    parts.push(`error-notice(${textLiteral(message.ending.text)})`);
  }
  return sequence(parts);
}

function messageCall(
  chat: TypstChat,
  message: ExportMessage,
  labels: TypstLabels,
): string {
  const time = typstString(chat.formatTime(message.createdAt));
  if (message.role === "user") {
    return (
      `#user-message(name: ${typstString(chat.userName)}, ` +
      `initials: ${typstString(initialsOf(chat.userName))}, time: ${time}, ` +
      `attachments: ${attachmentsCall(message, labels)}, ` +
      `${plainTextToTypst(message.text)})`
    );
  }
  const model = message.modelId ? chat.modelName(message.modelId) : null;
  return (
    `#assistant-message(name: ${typstString(labels.assistant)}, ` +
    `model: ${model ? typstString(model) : "none"}, time: ${time}, ` +
    `${assistantBody(message, labels)})`
  );
}

/** The document's source; compile it with the template beside it. */
export function chatToTypst(chat: TypstChat, labels: TypstLabels): string {
  const title = chat.title?.trim() || labels.untitled;
  const settings = [
    `app-name: ${typstString(chat.appName)}`,
    `app-url: link(${typstString(chat.appUrl)}, ${typstString(hostOf(chat.appUrl))})`,
    `kicker: ${typstString(labels.kicker)}`,
    `title: ${textLiteral(title)}`,
    `meta: (${chat.meta.map(typstString).join(", ")},)`,
    `exported: ${typstString(chat.exported)}`,
    `page-label: ${typstString(labels.pageLabel)}`,
    `digits: ${chat.digits ? `(${chat.digits.map(typstString).join(", ")},)` : "none"}`,
    `lang: ${typstString(chat.lang)}`,
  ];
  const messages = chat.messages
    .filter(hasContent)
    .map((message) => messageCall(chat, message, labels));
  return [
    '#import "chat-export.typ": *',
    `#show: chat-export.with(${settings.join(", ")})`,
    ...messages,
    "",
  ].join("\n\n");
}

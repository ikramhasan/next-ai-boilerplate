/*
 * Replies to passages, as message text: each is a Markdown quote (`> `) of
 * the passage and what the user says about it, then the composer's own text.
 * The message stays one plain text: the model reads the quotes as Markdown,
 * and nothing else has to know about replies. Reading it back needs only the
 * quote lines; the rest of a user's message is shown as typed.
 */

export interface QuotedReply {
  quote: string;
  text: string;
}

// A quote needs its space (or an empty line): ">_<" and ">5" are text.
const QUOTE_LINE = /^ {0,3}>(?: |$)/;
// As in Markdown: the words after an opening ``` hold no backtick (else it is
// inline code), and nothing follows a closing one.
const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;

/** The code fence open after `line`. */
function fenceAfter(line: string, open: string | null): string | null {
  if (open === null) {
    const match = FENCE_OPEN.exec(line);
    return match?.[1] ?? match?.[2] ?? null;
  }
  return FENCE_CLOSE.exec(line)?.[1]?.startsWith(open) ? null : open;
}

/** Each line as a quote line; an empty one keeps the quote together. */
function quoteLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

/** A reply's text; a code block left open would swallow what follows it. */
function closed(text: string): string {
  const fence = text
    .split("\n")
    .reduce<string | null>((open, line) => fenceAfter(line, open), null);
  return fence === null ? text : `${text}\n${fence}`;
}

/** The replies, in order, then `text` (either may be empty). */
export function formatReplies(
  replies: readonly QuotedReply[],
  text = "",
): string {
  return [
    ...replies.flatMap((reply) => [
      quoteLines(reply.quote.trim()),
      closed(reply.text.trim()),
    ]),
    text.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export interface MessageSegment {
  kind: "quote" | "text";
  text: string;
}

/**
 * A user's message cut into quotes and text. Lines inside a code fence are
 * text (a pasted shell prompt is not a quote); blank lines between two
 * segments belong to neither.
 */
export function messageSegments(message: string): MessageSegment[] {
  const segments: { kind: MessageSegment["kind"]; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of message.replace(/\r\n?/g, "\n").split("\n")) {
    const quote: boolean = fence === null && QUOTE_LINE.test(line);
    fence = quote ? fence : fenceAfter(line, fence);
    const kind = quote ? "quote" : "text";
    const content = quote ? line.replace(QUOTE_LINE, "") : line;
    const last = segments.at(-1);
    if (last?.kind === kind) {
      last.lines.push(content);
    } else {
      segments.push({ kind, lines: [content] });
    }
  }
  return segments
    .map(({ kind, lines }) => ({
      kind,
      text: lines.join("\n").replace(/^(?:[^\S\n]*\n)+|\s+$/g, ""),
    }))
    .filter((segment) => segment.text !== "");
}

/** What the user wrote, without the passages: one line in a list. */
export function withoutQuotes(message: string): string {
  const segments = messageSegments(message);
  const own = segments.filter((segment) => segment.kind === "text");
  return (own.length > 0 ? own : segments)
    .map((segment) => segment.text)
    .join("\n\n");
}

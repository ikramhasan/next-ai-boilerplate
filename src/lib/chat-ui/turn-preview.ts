import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { withoutQuotes } from "./reply-format";

/*
 * What the conversation's timeline (`conversation-timeline.tsx`) says of a
 * turn: the question in a line, and the start of its answer as plain text.
 */

/** More than a card's lines hold; the rest of a long text is never read. */
const PREVIEW_CHARS = 400;
/** More than the card's one line; also what a screen reader says of a tick. */
const QUESTION_CHARS = 120;

/**
 * Never half of a character that takes two code units: the server's HTML
 * would hold another text than the browser renders.
 */
function cut(text: string, length: number): string {
  return text.slice(0, length).replace(/\p{Cs}$/u, "");
}

function textsOf(message: ChatUIMessage): string[] {
  return message.parts.flatMap((part) =>
    part.type === "text" && part.text.trim() ? [part.text] : [],
  );
}

/** Markdown as one line of plain text: its marks dropped, its words kept. */
export function plainLine(markdown: string): string {
  const line = markdown
    .slice(0, PREVIEW_CHARS * 2)
    .replace(/^[ \t]*(?:`{3,}|~{3,}).*$/gmu, "")
    // A table's rule (one class, no nested repeats: a long rule that ends
    // in something else must not take exponential time).
    .replace(/^(?=.*-{3})[ \t|:+-]+$/gmu, "")
    .replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s[^)]*)?\)/gu, "$1")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+\.[ \t]+)/gmu, "")
    .replace(/\*\*|__|`+|~~/gu, "")
    .replace(/(?<![\w*])\*(?=\S)([^*\n]+)\*(?![\w*])/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
  return cut(line, PREVIEW_CHARS);
}

/** The question in a line; the names of its files when it has no words. */
export function questionLine(message: ChatUIMessage): string {
  const text = withoutQuotes(textsOf(message).join("\n\n"));
  if (text) {
    return cut(text.replace(/\s+/gu, " "), QUESTION_CHARS);
  }
  return message.parts
    .flatMap((part) => (part.type === "file" ? [part.filename ?? ""] : []))
    .filter(Boolean)
    .join(", ");
}

/**
 * The start of the answer to a question: the last thing said
 * in it, after any "Let me check" before the tools ran. Empty while there
 * is none.
 */
export function answerLine(
  messages: readonly ChatUIMessage[],
  questionId: string,
): string {
  const index = messages.findIndex((message) => message.id === questionId);
  const answer = index < 0 ? undefined : messages[index + 1];
  return answer?.role === "assistant"
    ? plainLine(textsOf(answer).at(-1) ?? "")
    : "";
}

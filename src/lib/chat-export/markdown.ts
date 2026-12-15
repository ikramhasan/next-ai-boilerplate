import { type ExportMessage, hasContent } from "./model";

/*
 * A chat as a Markdown document. Pure: the route reads the chat into
 * `ExportMessage`s (`model.ts`) and passes the words in the viewer's
 * language. Messages' own text is kept as written (answers are Markdown
 * already); everything this file adds is escaped.
 */

export interface MarkdownLabels {
  /** Shown when the chat has no title yet. */
  untitled: string;
  user: string;
  assistant: string;
  attachments: string;
  /** A file without a name. */
  file: string;
  question: string;
  answer: string;
  skipped: string;
  sources: string;
  stopped: string;
}

/** Text that reads as itself, not as Markdown, inside a line. */
function inline(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>#|~]/g, (char) => `\\${char}`);
}

/** A URL safe inside `(...)` of a Markdown link. */
function linkTarget(url: string): string {
  return url.replace(
    /[()\s<>]/g,
    (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

function messageBlock(
  message: ExportMessage,
  labels: MarkdownLabels,
): string | null {
  if (!hasContent(message)) {
    return null;
  }
  const blocks: string[] = [];
  if (message.text) {
    blocks.push(message.text);
  }
  if (message.attachments.length > 0) {
    const names = message.attachments.map(
      (file) => inline(file.name ?? "") || labels.file,
    );
    blocks.push(`*${labels.attachments}:* ${names.join(", ")}`);
  }
  for (const answers of message.questions) {
    blocks.push(
      answers
        .map(
          ({ question, answer }) =>
            `> **${labels.question}:** ${inline(question)}\n>\n` +
            `> **${labels.answer}:** ${answer === null ? `*${labels.skipped}*` : inline(answer)}`,
        )
        .join("\n>\n"),
    );
  }
  if (message.sources.length > 0) {
    const items = message.sources.map(
      (source, index) =>
        `${index + 1}. [${inline(source.title) || source.site}](${linkTarget(source.url)})`,
    );
    blocks.push(`**${labels.sources}**\n\n${items.join("\n")}`);
  }
  if (message.ending?.kind === "stopped") {
    blocks.push(`*${labels.stopped}*`);
  } else if (message.ending?.kind === "error") {
    blocks.push(`> ${inline(message.ending.text)}`);
  }
  const role = message.role === "user" ? labels.user : labels.assistant;
  return `## ${inline(role)}\n\n${blocks.join("\n\n")}`;
}

export function chatToMarkdown(
  chat: { title: string | null; messages: readonly ExportMessage[] },
  labels: MarkdownLabels,
): string {
  const title = inline(chat.title ?? "") || inline(labels.untitled);
  const messages = chat.messages.flatMap(
    (message) => messageBlock(message, labels) ?? [],
  );
  return `${[`# ${title}`, ...messages].join("\n\n---\n\n")}\n`;
}

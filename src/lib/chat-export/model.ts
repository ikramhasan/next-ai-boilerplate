import { sourcesOf } from "@/components/chat/sources";
import {
  type ChatMessageStatus,
  type ChatUIMessage,
  cutShortOf,
} from "@/lib/ai/chat/types";
import type { AskUserOutput } from "@/lib/ai/tools/schemas";
import { nameAttachments } from "./name-attachments";

/*
 * What an export holds, read once from the loaded chat and written out by
 * each format (`markdown.ts`, `typst.ts`). Pure.
 *
 * What a reader of the conversation sees, on the selected branch: the
 * messages' text, the names of attached files, the questions the assistant
 * asked with the answers given, and the web pages an answer drew on.
 * Reasoning, tool activity, usage and other branches are left out.
 */

export interface ChatExportMessage {
  message: ChatUIMessage;
  status: ChatMessageStatus;
  createdAt: Date;
}

export interface ExportAttachment {
  /** The file's name, or null when it has none. */
  name: string | null;
  /** A short type label for its chip ("PDF", "CSV"), or null. */
  kind: string | null;
}

export interface ExportAnswer {
  question: string;
  /** What the user picked or typed; null when they skipped it. */
  answer: string | null;
}

export interface ExportSource {
  title: string;
  site: string;
  url: string;
}

export type ExportEnding =
  { kind: "stopped" } | { kind: "error"; text: string } | null;

export interface ExportMessage {
  role: "user" | "assistant";
  /** The text parts, trimmed, as written (Markdown for answers). */
  text: string;
  createdAt: Date;
  /** The model that answered (assistant messages). */
  modelId: string | null;
  attachments: ExportAttachment[];
  /** One list per answered `askUser` call. */
  questions: ExportAnswer[][];
  sources: ExportSource[];
  ending: ExportEnding;
}

function textOf(message: ChatUIMessage): string {
  // Only an answer is Markdown; a user's text is exactly what they typed.
  const written = (text: string) =>
    message.role === "assistant" ? nameAttachments(text) : text;
  return message.parts
    .flatMap((part) =>
      part.type === "text" ? [written(part.text).trim()] : [],
    )
    .filter(Boolean)
    .join("\n\n");
}

const KIND = /^[a-z0-9]{1,5}$/i;

/** "PDF" for `report.pdf`, else the media type's ("PNG" for image/png). */
function kindOf(
  filename: string | undefined,
  mediaType: string,
): string | null {
  const extension = filename?.split(".").at(-1);
  if (extension && extension !== filename && KIND.test(extension)) {
    return extension.toUpperCase();
  }
  const subtype = mediaType.split("/")[1]?.split(/[;+.-]/)[0];
  return subtype && KIND.test(subtype) ? subtype.toUpperCase() : null;
}

function attachmentsOf(message: ChatUIMessage): ExportAttachment[] {
  return message.parts.flatMap((part) =>
    part.type === "file"
      ? [
          {
            name: part.filename?.trim() || null,
            kind: kindOf(part.filename, part.mediaType),
          },
        ]
      : [],
  );
}

function answerOf(answer: AskUserOutput["answers"][number]): string | null {
  if (answer.status === "skipped") {
    return null;
  }
  const picked = (answer.selected ?? []).map((option) => option.label.trim());
  const typed = answer.text?.trim();
  const all = (typed ? [...picked, typed] : picked).filter(Boolean);
  return all.length > 0 ? all.join(", ") : null;
}

function questionsOf(message: ChatUIMessage): ExportAnswer[][] {
  return message.parts.flatMap((part) => {
    if (
      part.type !== "tool-askUser" ||
      part.state !== "output-available" ||
      part.output.status !== "answered"
    ) {
      return [];
    }
    return [
      part.output.answers.map((answer) => ({
        question: answer.question,
        answer: answerOf(answer),
      })),
    ];
  });
}

function modelOf(message: ChatUIMessage): string | null {
  return (
    message.metadata?.usage?.model ?? message.metadata?.requestedModel ?? null
  );
}

function endingOf(
  message: ChatUIMessage,
  status: ChatMessageStatus,
  errorText: (message: ChatUIMessage) => string,
): ExportEnding {
  if (status === "stopped" || cutShortOf(message.metadata)) {
    return { kind: "stopped" };
  }
  if (status === "failed" || status === "refused") {
    return { kind: "error", text: errorText(message) };
  }
  return null;
}

function sourcesIn(message: ChatUIMessage): ExportSource[] {
  return sourcesOf(message.parts).map((source) => ({
    title: source.title,
    site: source.domain,
    url: source.url,
  }));
}

/**
 * The messages to export, in order. `errorText` words a failed or refused
 * answer's error in the viewer's language.
 */
export function exportMessages(
  messages: readonly ChatExportMessage[],
  errorText: (message: ChatUIMessage) => string,
): ExportMessage[] {
  return messages.flatMap(({ message, status, createdAt }): ExportMessage[] => {
    const shared = { text: textOf(message), createdAt };
    if (message.role === "user") {
      return [
        {
          ...shared,
          role: "user",
          modelId: null,
          attachments: attachmentsOf(message),
          questions: [],
          sources: [],
          ending: null,
        },
      ];
    }
    if (message.role !== "assistant") {
      return [];
    }
    return [
      {
        ...shared,
        role: "assistant",
        modelId: modelOf(message),
        attachments: [],
        questions: questionsOf(message),
        sources: sourcesIn(message),
        ending: endingOf(message, status, errorText),
      },
    ];
  });
}

/** Whether a message has anything to show. */
export function hasContent(message: ExportMessage): boolean {
  return (
    message.text !== "" ||
    message.attachments.length > 0 ||
    message.questions.length > 0 ||
    message.sources.length > 0 ||
    message.ending !== null
  );
}

const MAX_FILENAME_CHARS = 80;

/**
 * The download's name: the chat's title without characters file systems
 * refuse, or the fallback.
 */
export function exportFilename(
  title: string | null,
  fallback: string,
  extension: string,
): string {
  const base = Array.from(
    (title ?? "")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
      .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+|\.+$/g, ""),
  )
    .slice(0, MAX_FILENAME_CHARS)
    .join("")
    .trim();
  return `${base || fallback}.${extension}`;
}

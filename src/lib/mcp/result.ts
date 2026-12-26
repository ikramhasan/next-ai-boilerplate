import "server-only";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { sanitizeFilename } from "@/lib/attachments/filename";
import { MAX_UPLOAD_BYTES } from "@/lib/attachments/limits";
import { AttachmentError, processAttachment } from "@/lib/attachments/process";
import { createAttachment, QuotaExceededError } from "@/lib/attachments/store";
import { capToolOutput } from "@/lib/connections/tool-output";
import { MAX_MCP_FILES_PER_CALL, MAX_MCP_OUTPUT_CHARS } from "./limits";
import { oneLine, visibleText } from "./text";

/*
 * What a server returned, as the model reads it and the message keeps it.
 *
 * - Text and structured data, cut to size. A server that sends the same
 *   data twice (the protocol asks it to, for old clients) is read once.
 * - Images and files become attachments of the answer, checked like any
 *   upload (`processAttachment`: the type comes from the bytes). Their
 *   bytes never enter the message, workflow storage or the model's prompt.
 * - Links to the server's resources stay links, to read with
 *   `readServerResource`.
 */

export interface ResultFile {
  url: string;
  name: string;
  kind: "image" | "file";
  markdown: string;
}

export interface ServerContent {
  text?: string;
  /** The server's structured result, or the start of it. */
  data?: unknown;
  files?: ResultFile[];
  links?: { uri: string; name: string }[];
  /** For the model: what is not here, and what to do with files. */
  notes?: string[];
}

type Block = CallToolResult["content"][number];

interface Raw {
  texts: string[];
  blobs: { base64: string; name: string }[];
  links: { uri: string; name: string }[];
  audio: number;
}

const fileNameOf = (uri: string) =>
  oneLine(
    decodeSafely(uri.split(/[?#]/, 1)[0]?.split("/").at(-1) ?? ""),
    100,
  ) ?? "file";

function decodeSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

interface Contents {
  uri: string;
  text?: unknown;
  blob?: unknown;
}

function addContents(raw: Raw, contents: Contents) {
  if (typeof contents.text === "string") {
    raw.texts.push(contents.text);
  } else if (typeof contents.blob === "string") {
    raw.blobs.push({ base64: contents.blob, name: fileNameOf(contents.uri) });
  }
}

function addBlock(raw: Raw, block: Block) {
  switch (block.type) {
    case "text":
      raw.texts.push(block.text);
      return;
    case "image":
      raw.blobs.push({ base64: block.data, name: "image" });
      return;
    case "audio":
      raw.audio++;
      return;
    case "resource_link":
      raw.links.push({
        uri: block.uri,
        name: oneLine(block.title ?? block.name, 200) ?? block.uri,
      });
      return;
    case "resource":
      addContents(raw, block.resource as Contents);
      return;
    default:
  }
}

/** Whether a text is `data` again; `data` is written out once for all. */
function repeats(data: unknown): (text: string) => boolean {
  if (data === undefined) {
    return () => false;
  }
  const json = JSON.stringify(data);
  return (text) => {
    try {
      return JSON.stringify(JSON.parse(text)) === json;
    } catch {
      return false;
    }
  };
}

interface Owner {
  userId: string;
  chatId: string;
  messageId: string;
}

async function saveBlob(
  blob: Raw["blobs"][number],
  owner: Owner,
): Promise<ResultFile | "too-large" | "unsupported" | "full"> {
  // Base64 is four characters for three bytes.
  if (blob.base64.length > (MAX_UPLOAD_BYTES * 4) / 3 + 4) {
    return "too-large";
  }
  const { savedFileOutput, withSaveSlot } = await import(
    "@/lib/ai/tools/save-file-store"
  );
  return withSaveSlot(owner.userId, async () => {
    try {
      const file = await processAttachment(
        new Uint8Array(Buffer.from(blob.base64, "base64")),
        blob.name,
      );
      const saved = await createAttachment({
        userId: owner.userId,
        file,
        filename: sanitizeFilename(blob.name, file.extension),
        link: { chatId: owner.chatId, messageId: owner.messageId },
      });
      const { url, name, kind, markdown } = savedFileOutput({
        ...saved,
        image: file.kind === "image",
      });
      return { url, name, kind, markdown };
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return "full";
      }
      if (error instanceof AttachmentError) {
        return error.code === "too_large" ? "too-large" : "unsupported";
      }
      throw error;
    }
  });
}

const LEFT_OUT = {
  "too-large": "A file was too large to keep.",
  unsupported: "A file of a type this chat cannot show was left out.",
  full: "The user's file storage is full, so a file was not kept. Tell them.",
} as const;

async function contentOf(
  raw: Raw,
  data: unknown,
  owner: Owner,
): Promise<ServerContent> {
  const notes = new Set<string>();
  const files: ResultFile[] = [];
  for (const blob of raw.blobs.slice(0, MAX_MCP_FILES_PER_CALL)) {
    const saved = await saveBlob(blob, owner);
    if (typeof saved === "string") {
      notes.add(LEFT_OUT[saved]);
    } else {
      files.push(saved);
    }
  }
  if (raw.blobs.length > MAX_MCP_FILES_PER_CALL) {
    notes.add(`Only the first ${MAX_MCP_FILES_PER_CALL} files were kept.`);
  }
  if (raw.audio > 0) {
    notes.add("Audio was left out: this chat cannot play it.");
  }
  if (files.length > 0) {
    notes.add(
      "The user does not see the files yet, and you cannot see inside them. Put a file's markdown in your answer, on a line of its own, exactly as it is, where it belongs.",
    );
  }
  const isData = repeats(data);
  const texts = raw.texts.filter((text) => !isData(text)).map(visibleText);
  const text = texts.join("\n\n").trim();
  // `capToolOutput` also makes both storable; half the room each.
  const room = data !== undefined && text ? 0.5 : 1;
  const max = MAX_MCP_OUTPUT_CHARS * room;
  if (text.length > max) {
    notes.add(
      "The text was too long and was cut off. Ask for less at a time if you need the rest.",
    );
  }
  return {
    ...(text
      ? { text: capToolOutput(text.slice(0, max), max * 3) as string }
      : {}),
    ...(data === undefined ? {} : { data: capToolOutput(data, max) }),
    ...(files.length > 0 ? { files } : {}),
    ...(raw.links.length > 0
      ? { links: capToolOutput(raw.links.slice(0, 50)) as Raw["links"] }
      : {}),
    ...(notes.size > 0 ? { notes: [...notes] } : {}),
  };
}

const emptyRaw = (): Raw => ({ texts: [], blobs: [], links: [], audio: 0 });

export async function readToolResult(
  result: CallToolResult,
  owner: Owner,
): Promise<ServerContent> {
  const raw = emptyRaw();
  for (const block of result.content ?? []) {
    addBlock(raw, block);
  }
  return contentOf(raw, result.structuredContent, owner);
}

export async function readResourceContents(
  contents: readonly Contents[],
  owner: Owner,
): Promise<ServerContent> {
  const raw = emptyRaw();
  for (const entry of contents) {
    addContents(raw, entry);
  }
  return contentOf(raw, undefined, owner);
}

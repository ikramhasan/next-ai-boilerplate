import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import type { TextFormat } from "@/lib/attachments/file-types";
import {
  MAX_TEXT_BYTES,
  MAX_UPLOAD_BYTES,
  UNATTACHED_TTL_MS,
} from "@/lib/attachments/limits";
import { hasBinaryControls } from "@/lib/attachments/text";
import type { UploadedAttachment } from "./uploads";

/*
 * Long pastes become a text file attached to the message instead of filling
 * the composer. Which ones, and how those not sent yet are kept, per chat like
 * the draft: in the tab's memory, so leaving the chat loses none, and in
 * localStorage for a reload. Each has a key of its own (two tabs never
 * overwrite each other's) with the draft's prefix, so whatever wipes drafts
 * wipes these.
 */

/** From this many characters a paste is a file: about two pages of prose. */
export const PASTE_FILE_CHARS = 5000;

/**
 * Most characters of pasted text localStorage holds, all chats together. It
 * has room for about five million, and drafts and replies need some. A paste
 * beyond it is kept without its text: a reload brings back the uploaded file.
 */
const MAX_STORED_CHARS = 2_000_000;

/** An upload this old may be deleted before its message is sent. */
const UPLOAD_FRESH_MS = UNATTACHED_TTL_MS - 4 * 60 * 60 * 1000;

export interface PastedText {
  id: string;
  name: string;
  /** When it was pasted: their order. */
  at: number;
  /** Bytes of the file. */
  size: number;
  /** Missing after a reload when it was too long to store. */
  text?: string;
  /** The finished upload, and when it finished. */
  uploaded?: UploadedAttachment;
  uploadedAt?: number;
}

/** Whether the paste's upload is there and will be for hours. */
export function hasFreshUpload(paste: PastedText): boolean {
  return (
    paste.uploaded !== undefined &&
    Date.now() - (paste.uploadedAt ?? 0) < UPLOAD_FRESH_MS
  );
}

/**
 * Whether a paste is attached as a file. Text the file would lose stays in
 * the field: more bytes than the model reads of a file while a message still
 * holds them all (Bengali takes three a character), and what the server does
 * not take for text (terminal escapes, nothing but spaces).
 */
export function pasteBecomesFile(text: string): boolean {
  if (
    text.length < PASTE_FILE_CHARS ||
    text.trim() === "" ||
    hasBinaryControls(text)
  ) {
    return false;
  }
  const bytes = new Blob([text]).size;
  return (
    bytes <= MAX_UPLOAD_BYTES &&
    (bytes <= MAX_TEXT_BYTES || text.length > MAX_MESSAGE_CHARS)
  );
}

/** Longer JSON stays `.txt`: parsing it would hold up the page for a label. */
const MAX_JSON_CHARS = 2_000_000;

/** The other formats show in a text's start, whatever its length. */
const HEAD_CHARS = 50_000;

/**
 * Marks of Markdown. The first two are also comments and lists in settings
 * and code, so they count only next to one of the others.
 */
const WEAK_MARKDOWN = [
  /^# \S.*\n[ \t]*\n/m,
  /^ {0,3}(?:[-*+]|\d{1,3}[.)]) \S/m,
];
const STRONG_MARKDOWN = [
  // A heading with an empty line after it; a comment has its code there.
  /^#{2,6} \S.*\n[ \t]*\n/m,
  /^ {0,3}```/m,
  /\[[^\]\n]{1,200}\]\((?:https?:|mailto:|[/#.])[^)\s]{0,500}\)/,
  // Not `x**2 + y**2`, nor `f(**a,**b)`.
  /(?:^|[^\w)*])\*\*[^\s*](?:[^*\n]{0,200}[^\s*])?\*\*(?![\w*])/m,
  /^ {0,3}\|?[ \t]*:?-{3,}:?[ \t]*\|/m,
];

function isJson(text: string): boolean {
  if (text.length > MAX_JSON_CHARS || !/^\s*[[{]/.test(text)) {
    return false;
  }
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The text from its first tag on: past leading comments and spaces. */
function fromRoot(text: string): string {
  let at = 0;
  for (;;) {
    while (/\s/.test(text.charAt(at))) {
      at++;
    }
    const end = text.startsWith("<!--", at) ? text.indexOf("-->", at) : -1;
    if (end < 0) {
      return text.slice(at);
    }
    at = end + 3;
  }
}

function isMarkdown(head: string): boolean {
  // A script's comments look like headings, a diff's lines like lists.
  if (head.startsWith("#!") || /^(?:diff --git |@@ -)/m.test(head)) {
    return false;
  }
  const count = (marks: RegExp[]) =>
    marks.filter((mark) => mark.test(head)).length;
  const strong = count(STRONG_MARKDOWN);
  return strong > 0 && strong + count(WEAK_MARKDOWN) > 1;
}

/**
 * The format of a pasted text (line ends `\n`), for its file's name. Plain
 * text unless it is clearly something else: the model reads the same words
 * either way.
 */
export function pastedFormat(text: string): TextFormat {
  if (isJson(text)) {
    return "json";
  }
  const head = text.slice(0, HEAD_CHARS);
  const declaration = /^\s*<\?xml\s[^>]*>/i.exec(head)?.[0];
  const root = fromRoot(head.slice(declaration?.length ?? 0));
  if (/^<(?:!doctype\s+html|html)[\s>]/i.test(root)) {
    return "html";
  }
  if (declaration) {
    return "xml";
  }
  return isMarkdown(head) ? "md" : "txt";
}

const DRAFT_PREFIX = "chat-draft:";
const prefixOf = (chatKey: string) => `${DRAFT_PREFIX}${chatKey}:paste:`;

/** This tab's pastes, by storage key. */
const inMemory = new Map<string, PastedText>();

function isPastedText(value: unknown): value is PastedText {
  const paste = value as Partial<PastedText> | null;
  return (
    typeof paste === "object" &&
    paste !== null &&
    typeof paste.id === "string" &&
    typeof paste.name === "string" &&
    typeof paste.at === "number" &&
    typeof paste.size === "number" &&
    (typeof paste.text === "string" || hasFreshUpload(paste as PastedText))
  );
}

const TAB_KEY = "paste-tab";

/**
 * This tab, across reloads. An upload belongs to the tab that made it: one
 * tab removing or sending a paste must not take the file from another.
 */
function tabId(): string {
  try {
    const id = sessionStorage.getItem(TAB_KEY) ?? crypto.randomUUID();
    sessionStorage.setItem(TAB_KEY, id);
    return id;
  } catch {
    return "";
  }
}

function storedKeys(matches: (key: string) => boolean): string[] {
  try {
    return Object.keys(localStorage).filter(matches);
  } catch {
    return [];
  }
}

function read(key: string): PastedText | null {
  try {
    const { tab, ...value } = JSON.parse(localStorage.getItem(key) ?? "{}");
    // Without its text the file is all there is, whoever uploaded it.
    const paste: unknown =
      tab === tabId() || value.text === undefined
        ? value
        : { ...value, uploaded: undefined };
    return isPastedText(paste) ? paste : null;
  } catch {
    return null;
  }
}

function store(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Storage full or unavailable.
    return false;
  }
}

function remove(key: string) {
  inMemory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

/** The chat's pastes not sent yet, oldest first. */
export function readPastes(chatKey: string): PastedText[] {
  const prefix = prefixOf(chatKey);
  const isOurs = (key: string) => key.startsWith(prefix);
  const keys = new Set([
    ...[...inMemory.keys()].filter(isOurs),
    ...storedKeys(isOurs),
  ]);
  return [...keys]
    .flatMap((key) => inMemory.get(key) ?? read(key) ?? [])
    .sort((a, b) => a.at - b.at);
}

/** Keep a paste, or what became of it since (its upload finished). */
export function keepPaste(chatKey: string, paste: PastedText) {
  const key = prefixOf(chatKey) + paste.id;
  inMemory.set(key, paste);
  let others = 0;
  for (const other of storedKeys((name) => name.includes(":paste:"))) {
    others += other === key ? 0 : (localStorage.getItem(other)?.length ?? 0);
  }
  const stored = { ...paste, tab: tabId() };
  const whole = JSON.stringify(stored);
  if (others + whole.length > MAX_STORED_CHARS || !store(key, whole)) {
    store(key, JSON.stringify({ ...stored, text: undefined }));
  }
}

/** Sent, removed, or its text is in the field. */
export function dropPaste(chatKey: string, id: string) {
  remove(prefixOf(chatKey) + id);
}

/** A deleted chat's draft, replies and pastes leave the device. */
export function forgetChatDraft(chatId: string) {
  const own = DRAFT_PREFIX + chatId;
  const isOurs = (key: string) => key === own || key.startsWith(`${own}:`);
  for (const key of [
    ...[...inMemory.keys()].filter(isOurs),
    ...storedKeys(isOurs),
  ]) {
    remove(key);
  }
}

/** Pastes sent lately, by URL: a message that comes back is editable again. */
const sent = new Map<string, PastedText>();
const MAX_SENT = 20;

export function rememberSent(paste: PastedText) {
  if (paste.uploaded) {
    sent.set(paste.uploaded.url, paste);
  }
  for (const url of [...sent.keys()].slice(0, -MAX_SENT)) {
    sent.delete(url);
  }
}

export function sentPaste(url: string): PastedText | undefined {
  return sent.get(url);
}

/** Empties this tab's memory (signing out; storage is wiped by prefix). */
export function forgetPastes() {
  inMemory.clear();
  sent.clear();
}

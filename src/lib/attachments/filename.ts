import { MAX_FILENAME_LENGTH } from "@/lib/attachments/limits";

/*
 * The name a user sees for an attachment. It is only ever stored in the
 * database and sent back as text or a download name; it never reaches a
 * storage key or a filesystem path.
 */

// Control, format (bidi overrides, zero-width) and line/paragraph separators.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
// Characters Windows refuses in a filename.
const RESERVED = /[<>:"|?*]/g;
const EXTENSION = /\.([A-Za-z0-9]{1,10})$/;
// Extensions we replace with the real one rather than append to.
const KNOWN_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "gif",
  "webp",
  "pdf",
  "heic",
  "heif",
  "avif",
  "bmp",
  "tif",
  "tiff",
  "svg",
  "htm",
  "html",
  "docx",
  "pptx",
  "xlsx",
  "doc",
  "ppt",
  "xls",
  "docm",
  "pptm",
  "xlsm",
  "odt",
  "odp",
  "ods",
  "rtf",
  "csv",
  "tsv",
  "txt",
  "text",
  "md",
  "markdown",
  "json",
  "xml",
  "yaml",
  "yml",
  "mp3",
  "m4a",
  "m4b",
  "wav",
  "aac",
  "flac",
  "ogg",
  "oga",
  "opus",
  "aiff",
  "aif",
  "amr",
  "mp4",
  "m4v",
  "mov",
  "qt",
  "webm",
]);

function stripExtension(name: string): string {
  const match = EXTENSION.exec(name);
  if (match?.[1] && KNOWN_EXTENSIONS.has(match[1].toLowerCase())) {
    return name.slice(0, -match[0].length);
  }
  return name;
}

/**
 * A safe display name from whatever the client sent. Keeps only the last
 * path segment, removes control and invisible characters (including bidi
 * overrides that disguise an extension), replaces Windows-reserved
 * characters, trims dots and spaces, caps the length, and makes the name
 * end in `extension` (the upload's real type, e.g. `pdf`, `pptx`), so a
 * downloaded PDF can never be saved as `.html`, and a presentation named
 * `report.docx` is stored as `report.pptx`.
 */
export function sanitizeFilename(raw: string, extension: string): string {
  const segment = raw.normalize("NFC").split(/[/\\]/).at(-1) ?? "";
  const cleaned = segment
    .replace(INVISIBLE, "")
    .replace(RESERVED, "_")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  const base = stripExtension(cleaned).replace(/[\s.]+$/g, "");
  const suffix = `.${extension}`;
  const room = MAX_FILENAME_LENGTH - suffix.length;
  const truncated = Array.from(base).slice(0, room).join("").trimEnd();
  return `${truncated || "attachment"}${suffix}`;
}

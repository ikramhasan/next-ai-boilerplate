/*
 * The files a user may attach, in one table. Client-safe and pure: the
 * composer reads it to accept and label files, the server to check them.
 *
 * Every attachment has two types:
 *
 * - the upload type: what the user attached. Its media type is what
 *   `POST /api/attachments` returns and what the message's file part carries,
 *   so it picks the chip's icon and label. The download gives this file back.
 * - what the model reads (`reads`): images as WebP and PDFs as they are, Word
 *   and PowerPoint converted to PDF (layout, images and charts survive),
 *   spreadsheets and text files as plain text, recordings (audio and video)
 *   as their transcript. The server decides it from the stored row, never
 *   from the message.
 */

/** The media types the model is ever sent. */
export type ModelMediaType = "image/webp" | "application/pdf" | "text/plain";

interface DocumentType {
  /** Media type of the upload, carried by the message's file part. */
  mediaType: string;
  /** Lower-case file extensions, the canonical one first. */
  extensions: readonly [string, ...string[]];
  /**
   * The type's short name in English ("Word"). The composer card says it
   * in the viewer's language: `chat.attachment.types.<format>`.
   */
  label: string;
  reads: ModelMediaType;
}

/**
 * Document formats beyond images and PDFs. `docx` and `pptx` go through the
 * converter; `xlsx` is read into text by the app; the rest are text already.
 */
export const DOCUMENT_TYPES = {
  docx: {
    mediaType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: ["docx"],
    label: "Word",
    reads: "application/pdf",
  },
  pptx: {
    mediaType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extensions: ["pptx"],
    label: "PowerPoint",
    reads: "application/pdf",
  },
  xlsx: {
    mediaType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensions: ["xlsx"],
    label: "Excel",
    reads: "text/plain",
  },
  csv: {
    mediaType: "text/csv",
    extensions: ["csv"],
    label: "CSV",
    reads: "text/plain",
  },
  tsv: {
    mediaType: "text/tab-separated-values",
    extensions: ["tsv"],
    label: "TSV",
    reads: "text/plain",
  },
  txt: {
    mediaType: "text/plain",
    extensions: ["txt"],
    label: "Text",
    reads: "text/plain",
  },
  md: {
    mediaType: "text/markdown",
    extensions: ["md", "markdown"],
    label: "Markdown",
    reads: "text/plain",
  },
  json: {
    mediaType: "application/json",
    extensions: ["json"],
    label: "JSON",
    reads: "text/plain",
  },
  html: {
    mediaType: "text/html",
    extensions: ["html", "htm"],
    label: "HTML",
    reads: "text/plain",
  },
  xml: {
    mediaType: "application/xml",
    extensions: ["xml"],
    label: "XML",
    reads: "text/plain",
  },
  yaml: {
    mediaType: "application/yaml",
    extensions: ["yaml", "yml"],
    label: "YAML",
    reads: "text/plain",
  },
} as const satisfies Record<string, DocumentType>;

export type DocumentFormat = keyof typeof DOCUMENT_TYPES;

/**
 * Formats with no signature in their bytes. The server accepts them only
 * when the content is text, and takes the format from the file's extension.
 */
export const TEXT_FORMATS = [
  "csv",
  "tsv",
  "txt",
  "md",
  "json",
  "html",
  "xml",
  "yaml",
] as const satisfies readonly DocumentFormat[];

export type TextFormat = (typeof TEXT_FORMATS)[number];

/**
 * Other files that are text: logs, settings, code. They are taken as plain
 * text and stored as such (`main.py` becomes `main.py.txt`).
 */
const PLAIN_TEXT_EXTENSIONS = [
  ...["text", "log", "jsonl", "ndjson", "rst", "tex", "srt", "vtt"],
  ...["toml", "ini", "cfg", "conf", "properties", "diff", "patch"],
  ...["css", "scss", "sass", "less", "js", "mjs", "cjs", "jsx"],
  ...["ts", "mts", "cts", "tsx", "vue", "svelte", "astro", "mdx"],
  ...["py", "ipynb", "rb", "php", "java", "kt", "kts", "scala", "groovy"],
  ...["gradle", "c", "h", "cc", "cpp", "hpp", "cs", "go", "rs", "swift"],
  ...["dart", "lua", "pl", "r", "jl", "ex", "exs", "erl", "hs", "clj"],
  ...["sql", "graphql", "gql", "proto", "prisma", "tf", "hcl"],
  ...["sh", "bash", "zsh", "fish", "ps1", "bat", "cmd"],
];

interface RecordingType {
  /** Media type of the upload, carried by the message's file part. */
  mediaType: string;
  /** Lower-case file extensions, the canonical one first. */
  extensions: readonly [string, ...string[]];
  /** What a composer card calls it: `chat.attachment.types.<kind>`. */
  kind: "audio" | "video";
}

/**
 * Audio and video, transcribed once after the upload
 * (`src/lib/transcription/`). Offered only where transcription is on: the
 * functions below take `recordings` for that. A message sent before it was
 * switched off keeps its recording.
 */
export const RECORDING_TYPES = {
  mp3: { mediaType: "audio/mpeg", extensions: ["mp3"], kind: "audio" },
  m4a: { mediaType: "audio/mp4", extensions: ["m4a", "m4b"], kind: "audio" },
  wav: { mediaType: "audio/wav", extensions: ["wav"], kind: "audio" },
  aac: { mediaType: "audio/aac", extensions: ["aac"], kind: "audio" },
  flac: { mediaType: "audio/flac", extensions: ["flac"], kind: "audio" },
  ogg: {
    mediaType: "audio/ogg",
    extensions: ["ogg", "oga", "opus"],
    kind: "audio",
  },
  aiff: { mediaType: "audio/aiff", extensions: ["aiff", "aif"], kind: "audio" },
  amr: { mediaType: "audio/amr", extensions: ["amr"], kind: "audio" },
  mp4: { mediaType: "video/mp4", extensions: ["mp4", "m4v"], kind: "video" },
  mov: {
    mediaType: "video/quicktime",
    extensions: ["mov", "qt"],
    kind: "video",
  },
  webm: { mediaType: "video/webm", extensions: ["webm"], kind: "video" },
} as const satisfies Record<string, RecordingType>;

export type RecordingFormat = keyof typeof RECORDING_TYPES;

const IMAGE_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const;

const PDF_MEDIA_TYPE = "application/pdf";

const FORMATS = Object.keys(DOCUMENT_TYPES) as DocumentFormat[];

const FORMAT_BY_EXTENSION: ReadonlyMap<string, DocumentFormat> = new Map([
  ...PLAIN_TEXT_EXTENSIONS.map((extension) => [extension, "txt"] as const),
  ...FORMATS.flatMap((format) =>
    DOCUMENT_TYPES[format].extensions.map(
      (extension) => [extension, format] as const,
    ),
  ),
]);

const FORMAT_BY_MEDIA_TYPE: ReadonlyMap<string, DocumentFormat> = new Map(
  FORMATS.map((format) => [DOCUMENT_TYPES[format].mediaType, format] as const),
);

const RECORDING_FORMATS = Object.keys(RECORDING_TYPES) as RecordingFormat[];

const RECORDING_BY_EXTENSION: ReadonlyMap<string, RecordingFormat> = new Map(
  RECORDING_FORMATS.flatMap((format) =>
    RECORDING_TYPES[format].extensions.map(
      (extension) => [extension, format] as const,
    ),
  ),
);

const RECORDING_BY_MEDIA_TYPE: ReadonlyMap<string, RecordingFormat> = new Map(
  RECORDING_FORMATS.map(
    (format) => [RECORDING_TYPES[format].mediaType, format] as const,
  ),
);

/** The lower-case extension of a file name, without the dot; "" if none. */
function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

/** The document format a file name's extension claims, or null. */
export function documentFormatOfName(filename: string): DocumentFormat | null {
  return FORMAT_BY_EXTENSION.get(extensionOf(filename)) ?? null;
}

/**
 * The media type of a picked file: its extension's, since browsers call a
 * TypeScript file a video and know no type for most text; else the browser's.
 */
export function mediaTypeOfFile(file: { name: string; type: string }): string {
  const format = documentFormatOfName(file.name);
  return format ? DOCUMENT_TYPES[format].mediaType : file.type;
}

/** The document format of an upload media type, or null (images, PDFs). */
function documentFormatOfMediaType(mediaType: string): DocumentFormat | null {
  return FORMAT_BY_MEDIA_TYPE.get(mediaType) ?? null;
}

/** The recording format a file name's extension claims, or null. */
export function recordingFormatOfName(
  filename: string,
): RecordingFormat | null {
  return RECORDING_BY_EXTENSION.get(extensionOf(filename)) ?? null;
}

/**
 * Whether the browser's `File` goes up as a recording. By its name, else
 * (a name without an extension) by its type; the server checks the bytes.
 */
export function isRecordingUpload(file: { name: string; type: string }) {
  return (
    recordingFormatOfName(file.name) !== null ||
    (extensionOf(file.name) === "" && /^(audio|video)\//.test(file.type))
  );
}

/** True for a media type a message's file part may carry. */
export function isAttachableMediaType(mediaType: string): boolean {
  return (
    mediaType === PDF_MEDIA_TYPE ||
    (IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType) ||
    FORMAT_BY_MEDIA_TYPE.has(mediaType) ||
    RECORDING_BY_MEDIA_TYPE.has(mediaType)
  );
}

/**
 * The file input's `accept`: media types for images and PDFs, and both the
 * media type and the extensions for documents (browsers report no type, or
 * the wrong one, for `.md`, `.csv` and friends).
 */
export const UPLOAD_ACCEPT = [
  ...IMAGE_MEDIA_TYPES,
  PDF_MEDIA_TYPE,
  ...FORMATS.flatMap((format) => [
    DOCUMENT_TYPES[format].mediaType,
    ...DOCUMENT_TYPES[format].extensions.map((extension) => `.${extension}`),
  ]),
  ...PLAIN_TEXT_EXTENSIONS.map((extension) => `.${extension}`),
].join(",");

/** The same with audio and video, where transcription is on. */
export const UPLOAD_ACCEPT_WITH_RECORDINGS = [
  UPLOAD_ACCEPT,
  ...RECORDING_FORMATS.flatMap((format) => [
    RECORDING_TYPES[format].mediaType,
    ...RECORDING_TYPES[format].extensions.map((extension) => `.${extension}`),
  ]),
].join(",");

/**
 * Whether the browser's `File` is one we take: a document by its extension
 * (the server checks the bytes), an image or PDF by its type, a recording
 * only where transcription is on.
 */
export function isAcceptedUpload(
  file: { name: string; type: string },
  { recordings = false }: { recordings?: boolean } = {},
) {
  return (
    (recordings && isRecordingUpload(file)) ||
    documentFormatOfName(file.name) !== null ||
    file.type === PDF_MEDIA_TYPE ||
    (IMAGE_MEDIA_TYPES as readonly string[]).includes(file.type)
  );
}

/**
 * The upload's type for its short name on a composer card ("Image", "PDF",
 * "Word"…: `chat.attachment.types.<type>` in the messages).
 */
export function uploadTypeOf(file: {
  name: string;
  type: string;
}): DocumentFormat | "pdf" | "image" | "audio" | "video" {
  const format =
    documentFormatOfMediaType(file.type) ?? documentFormatOfName(file.name);
  if (format) {
    return format;
  }
  const recording =
    RECORDING_BY_MEDIA_TYPE.get(file.type) ?? recordingFormatOfName(file.name);
  if (recording) {
    return RECORDING_TYPES[recording].kind;
  }
  return file.type === PDF_MEDIA_TYPE ? "pdf" : "image";
}

/** True when the upload is converted to a PDF on the server (takes longer). */
export function isConvertedUpload(file: { name: string; type: string }) {
  const format =
    documentFormatOfMediaType(file.type) ?? documentFormatOfName(file.name);
  return format !== null && DOCUMENT_TYPES[format].reads === PDF_MEDIA_TYPE;
}

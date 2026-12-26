import "server-only";
import sharp from "sharp";
import {
  ConverterError,
  type ConverterFailure,
  convertToPdf,
  inspectPdf,
} from "@/lib/attachments/converter";
import {
  DOCUMENT_TYPES,
  type ModelMediaType,
} from "@/lib/attachments/file-types";
import {
  MAX_CONVERSION_MARKUP_BYTES,
  MAX_IMAGE_EDGE,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  MAX_STORED_IMAGE_BYTES,
  MAX_UPLOAD_BYTES,
  THUMBNAIL_EDGE,
} from "@/lib/attachments/limits";
import {
  checkPdf,
  detectFileType,
  type ImageFormat,
} from "@/lib/attachments/sniff";
import {
  readSpreadsheet,
  SpreadsheetError,
} from "@/lib/attachments/spreadsheet";
import { capText } from "@/lib/attachments/text";
import {
  isZip,
  readZipDirectory,
  type ZipDirectory,
  type ZipEntry,
  ZipError,
} from "@/lib/attachments/zip";
import {
  inflateEntry,
  verifyDeclaredSizes,
} from "@/lib/attachments/zip-inflate";
import { inspectImage, untrustedImageOptions } from "@/lib/images/inspect";

/*
 * Turns an uploaded file into what we store: the object the model reads,
 * and for documents the upload itself, kept so the download gives back
 * what the user attached. The type comes from the bytes (`detectFileType`;
 * the filename only for text formats) and, for images, must agree with what
 * sharp decodes. Everything is done here, once, at upload: the stored
 * result is what the model reads on every turn, byte for byte (two
 * conversions of one file differ, and the prompt cache needs equal bytes).
 *
 * - Images are decoded and re-encoded to WebP: EXIF/GPS and every other
 *   metadata block, plus anything appended after the image data (an HTML or
 *   PDF polyglot tail), are dropped. EXIF orientation is applied first. The
 *   longest edge is scaled down to 2576 px. Animated GIFs and WebPs keep
 *   only their first frame, which is all Claude reads anyway. The original
 *   is not kept: stripping the metadata is the point.
 * - PDFs cannot be re-encoded and are stored byte for byte after cheap
 *   structural checks and a page count from the converter; they are only
 *   ever served as downloads.
 * - Word and PowerPoint files are converted to PDF by the converter, and
 *   the PDF is checked like an upload. A file built to exhaust the
 *   converter (more markup than it has memory for, or entries that hold more
 *   than they declare) is refused before it is sent.
 * - Excel workbooks are read into text (`spreadsheet.ts`).
 * - Text formats (CSV, Markdown, JSON, code…) are decoded to UTF-8 and cut to size.
 */

export type AttachmentRejection =
  | "empty_file"
  | "too_large"
  | "too_many_pixels"
  | "too_many_pages"
  | "unsupported_type"
  | "invalid_file"
  | "encrypted_pdf"
  | "encrypted_file"
  | "conversion_failed"
  | "conversion_timeout"
  | "converter_busy"
  | "converter_unavailable";

export class AttachmentError extends Error {
  readonly code: AttachmentRejection;
  constructor(code: AttachmentRejection) {
    super(`Attachment rejected: ${code}`);
    this.name = "AttachmentError";
    this.code = code;
  }
}

export type ProcessedAttachment = {
  kind: "image" | "pdf" | "text";
  /** What the model reads. */
  data: Uint8Array;
  /** The media type of `data`. */
  mediaType: ModelMediaType;
  /**
   * The upload's media type, which the response and the message's file part
   * carry: `image/webp` for images (the upload is not kept),
   * `application/pdf`, or the document format's.
   */
  uploadMediaType: string;
  /** The upload's real extension, without the dot, for the stored name. */
  extension: string;
  /** The upload's bytes when `data` is not them byte for byte, else null. */
  original: Uint8Array | null;
  /** Pages of the PDF the model reads; null for images and text. */
  pageCount: number | null;
  /** The text was cut to `MAX_TEXT_BYTES` (and says so in the text). */
  truncated: boolean;
  width: number | null;
  height: number | null;
  /** The source had more than one frame; only the first was kept. */
  animated: boolean;
  thumbnail: Uint8Array | null;
};

const NOT_AN_IMAGE = {
  width: null,
  height: null,
  animated: false,
  thumbnail: null,
} as const;

const IMAGE_FORMATS = new Set(["jpeg", "png", "webp", "gif"]);
// Tried in order until the image fits under MAX_STORED_IMAGE_BYTES.
const WEBP_QUALITIES = [90, 80, 70, 60] as const;

async function encodeImage(input: Uint8Array, quality: number) {
  return sharp(input, untrustedImageOptions)
    .rotate()
    .resize({
      width: MAX_IMAGE_EDGE,
      height: MAX_IMAGE_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality, smartSubsample: true })
    .timeout({ seconds: 20 })
    .toBuffer({ resolveWithObject: true });
}

async function encodeThumbnail(image: Uint8Array) {
  return sharp(image, untrustedImageOptions)
    .resize({
      width: THUMBNAIL_EDGE,
      height: THUMBNAIL_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 75 })
    .timeout({ seconds: 10 })
    .toBuffer();
}

async function processImage(
  input: Uint8Array,
  sniffed: ImageFormat,
): Promise<ProcessedAttachment> {
  const inspected = await inspectImage(input, IMAGE_FORMATS);
  if (!inspected.ok) {
    throw new AttachmentError(
      inspected.code === "too_large" ? "too_many_pixels" : "invalid_file",
    );
  }
  // The magic bytes and the decoder must agree on the format.
  if (inspected.metadata.format !== sniffed) {
    throw new AttachmentError("invalid_file");
  }
  try {
    for (const quality of WEBP_QUALITIES) {
      const { data, info } = await encodeImage(input, quality);
      if (data.byteLength <= MAX_STORED_IMAGE_BYTES) {
        return {
          kind: "image",
          data: new Uint8Array(data),
          mediaType: "image/webp",
          uploadMediaType: "image/webp",
          extension: "webp",
          original: null,
          pageCount: null,
          truncated: false,
          width: info.width,
          height: info.height,
          animated: (inspected.metadata.pages ?? 1) > 1,
          thumbnail: new Uint8Array(await encodeThumbnail(data)),
        };
      }
    }
  } catch {
    throw new AttachmentError("invalid_file");
  }
  throw new AttachmentError("too_large");
}

// How converter failures reach the user. `unreadable` and `too_large` depend
// on what was sent, so the caller decides those.
const CONVERTER_REJECTIONS: Record<
  Exclude<ConverterFailure, "unreadable" | "too_large">,
  AttachmentRejection
> = {
  password_protected: "encrypted_file",
  timeout: "conversion_timeout",
  busy: "converter_busy",
  unavailable: "converter_unavailable",
};

/** Run a converter call, turning its failures into rejections. */
async function withConverter<T>(
  call: () => Promise<T>,
  rejections: {
    unreadable: AttachmentRejection;
    too_large?: AttachmentRejection;
  },
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ConverterError)) {
      throw error;
    }
    const { failure } = error;
    if (failure === "unreadable" || failure === "too_large") {
      throw new AttachmentError(rejections[failure] ?? rejections.unreadable);
    }
    throw new AttachmentError(CONVERTER_REJECTIONS[failure]);
  }
}

/**
 * Check a PDF the model is to read: the structural checks, then the page
 * count from the converter. The rejections for a PDF that fails them differ:
 * an uploaded PDF is the user's file, a converted one is our conversion.
 */
async function checkModelPdf(
  pdf: Uint8Array,
  {
    invalid,
    encrypted,
  }: { invalid: AttachmentRejection; encrypted: AttachmentRejection },
): Promise<number> {
  if (pdf.byteLength > MAX_PDF_BYTES) {
    throw new AttachmentError("too_large");
  }
  const check = checkPdf(pdf);
  if (check === "encrypted") {
    throw new AttachmentError(encrypted);
  }
  if (check !== "ok") {
    throw new AttachmentError(invalid);
  }
  const info = await withConverter(() => inspectPdf(pdf), {
    unreadable: invalid,
  });
  if (info.encrypted) {
    throw new AttachmentError(encrypted);
  }
  if (info.pages === 0) {
    throw new AttachmentError(invalid);
  }
  if (info.pages > MAX_PDF_PAGES) {
    throw new AttachmentError("too_many_pages");
  }
  return info.pages;
}

async function processPdf(input: Uint8Array): Promise<ProcessedAttachment> {
  const pageCount = await checkModelPdf(input, {
    invalid: "invalid_file",
    encrypted: "encrypted_pdf",
  });
  return {
    kind: "pdf",
    data: input,
    mediaType: "application/pdf",
    uploadMediaType: "application/pdf",
    extension: "pdf",
    original: null,
    pageCount,
    truncated: false,
    ...NOT_AN_IMAGE,
  };
}

const MARKUP_PART = /\.(xml|rels|vml)$/i;

/** Archives inside archives looked into: a document in a document. */
const MAX_NESTED_ARCHIVES = 3;

/**
 * Whether an entry's first bytes read as text, and so may be markup whatever
 * the entry is called: the converter finds a document's parts through its
 * relationships, so one named `image.png` is parsed all the same, and it takes
 * in RTF and HTML parts too. Pictures, fonts and media all begin with control
 * characters; the zero bytes of UTF-16 and UTF-32 do not count.
 */
function looksLikeText(head: Uint8Array): boolean {
  return head.every(
    (byte) => byte === 0 || (byte >= 0x09 && byte <= 0x0d) || byte >= 0x20,
  );
}

async function inflateWhole(
  archive: Uint8Array,
  entry: ZipEntry,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of inflateEntry(archive, entry, MAX_UPLOAD_BYTES)) {
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The markup an archive holds, by what its parts are, not only by their names,
 * and with that of the archives in it (Word can embed whole documents, which
 * the converter opens). Throws `conversion_failed` past the limit, and
 * `ZipError` for an archive that holds more than it declares.
 */
async function markupIn(
  archive: Uint8Array,
  zip: ZipDirectory,
  depth = 0,
): Promise<number> {
  let markup = 0;
  const count = (bytes: number) => {
    markup += bytes;
    if (markup > MAX_CONVERSION_MARKUP_BYTES) {
      throw new AttachmentError("conversion_failed");
    }
  };
  // By name first: it costs nothing to refuse before unpacking.
  for (const entry of zip.entries) {
    if (MARKUP_PART.test(entry.name)) {
      count(entry.uncompressedSize);
    }
  }
  const nested: ZipEntry[] = [];
  await verifyDeclaredSizes(archive, zip, (entry, head) => {
    if (isZip(head)) {
      nested.push(entry);
    } else if (!MARKUP_PART.test(entry.name) && looksLikeText(head)) {
      count(entry.uncompressedSize);
    }
  });
  if (nested.length > 0 && depth >= MAX_NESTED_ARCHIVES) {
    throw new AttachmentError("conversion_failed");
  }
  for (const entry of nested) {
    const inner = await inflateWhole(archive, entry);
    count(await markupIn(inner, readZipDirectory(inner), depth + 1));
  }
  return markup;
}

/**
 * Refuse a Word or PowerPoint file the converter must not be given: its
 * memory grows with the markup it parses, and it trusts the sizes a ZIP
 * declares. Both are checked here, where a refusal costs one upload instead
 * of the converter everyone shares.
 */
async function checkConvertible(input: Uint8Array, zip: ZipDirectory) {
  try {
    await markupIn(input, zip);
  } catch (error) {
    if (error instanceof ZipError) {
      throw new AttachmentError("invalid_file");
    }
    throw error;
  }
}

async function processConverted(
  input: Uint8Array,
  format: "docx" | "pptx",
  zip: ZipDirectory,
): Promise<ProcessedAttachment> {
  await checkConvertible(input, zip);
  const convert = (images: "default" | "compact") =>
    withConverter(() => convertToPdf(input, format, images), {
      unreadable: "conversion_failed",
      too_large: "too_large",
    });
  let pdf: Uint8Array;
  try {
    pdf = await convert("default");
  } catch (error) {
    if (!(error instanceof AttachmentError && error.code === "too_large")) {
      throw error;
    }
    // Mostly images: once more with smaller, more compressed ones.
    pdf = await convert("compact");
  }
  const pageCount = await checkModelPdf(pdf, {
    invalid: "conversion_failed",
    encrypted: "conversion_failed",
  });
  return {
    kind: "pdf",
    data: pdf,
    mediaType: "application/pdf",
    uploadMediaType: DOCUMENT_TYPES[format].mediaType,
    extension: format,
    original: input,
    pageCount,
    truncated: false,
    ...NOT_AN_IMAGE,
  };
}

const encoder = new TextEncoder();

function textResult(
  input: Uint8Array,
  format: keyof typeof DOCUMENT_TYPES,
  text: string,
  truncated: boolean,
): ProcessedAttachment {
  const data = encoder.encode(text);
  const unchanged = Buffer.from(data).equals(Buffer.from(input));
  return {
    kind: "text",
    data,
    mediaType: "text/plain",
    uploadMediaType: DOCUMENT_TYPES[format].mediaType,
    extension: DOCUMENT_TYPES[format].extensions[0],
    original: unchanged ? null : input,
    pageCount: null,
    truncated,
    ...NOT_AN_IMAGE,
  };
}

async function processSpreadsheet(
  input: Uint8Array,
  zip: ZipDirectory,
): Promise<ProcessedAttachment> {
  try {
    const { text, truncated } = await readSpreadsheet(input, zip);
    return textResult(input, "xlsx", text, truncated);
  } catch (error) {
    if (error instanceof SpreadsheetError) {
      throw new AttachmentError(
        error.reason === "timeout" ? "conversion_timeout" : "invalid_file",
      );
    }
    throw error;
  }
}

/**
 * Validate and convert an upload. `rawFilename` is what the client sent; it
 * only decides between the text formats. Throws `AttachmentError`.
 */
export async function processAttachment(
  input: Uint8Array,
  rawFilename: string,
): Promise<ProcessedAttachment> {
  const detected = detectFileType(input, rawFilename);
  if (!detected.ok) {
    throw new AttachmentError(detected.code);
  }
  switch (detected.kind) {
    case "image":
      return processImage(input, detected.format);
    case "pdf":
      return processPdf(input);
    case "office":
      return detected.format === "xlsx"
        ? processSpreadsheet(input, detected.zip)
        : processConverted(input, detected.format, detected.zip);
    case "text": {
      const { text, truncated } = capText(detected.text);
      return textResult(input, detected.format, text, truncated);
    }
  }
}

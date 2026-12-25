import {
  type DocumentFormat,
  documentFormatOfName,
  TEXT_FORMATS,
  type TextFormat,
} from "@/lib/attachments/file-types";
import { decodeText } from "@/lib/attachments/text";
import {
  isZip,
  readZipDirectory,
  type ZipDirectory,
  ZipError,
} from "@/lib/attachments/zip";

/*
 * File type detection from content. Pure functions, so they can be unit
 * tested.
 *
 * The type comes from the bytes: a signature at offset 0, and for ZIP
 * archives the parts inside. The client's MIME type is never consulted. The
 * filename is consulted in one place only: text formats (CSV, plain text,
 * JSON, HTML, code…) have no signature, so a file is taken as one of them only
 * when its name has that extension AND its content decodes as text. A name
 * never makes binary content acceptable, and never decides between the
 * formats that do have a signature.
 */

export type ImageFormat = "jpeg" | "png" | "gif" | "webp";
export type OfficeFormat = "docx" | "pptx" | "xlsx";

export type Detection =
  | { ok: true; kind: "image"; format: ImageFormat }
  | { ok: true; kind: "pdf" }
  | { ok: true; kind: "office"; format: OfficeFormat; zip: ZipDirectory }
  | { ok: true; kind: "text"; format: TextFormat; text: string }
  | {
      ok: false;
      code:
        | "unsupported_type"
        | "invalid_file"
        | "encrypted_file"
        | "too_large"
        | "empty_file";
    };

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0) {
  if (bytes.byteLength < at + signature.length) {
    return false;
  }
  return signature.every((byte, index) => bytes[at + index] === byte);
}

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF87 = ascii("GIF87a");
const GIF89 = ascii("GIF89a");
const RIFF = ascii("RIFF");
const WEBP = ascii("WEBP");
const PDF = ascii("%PDF-");
const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** An image or PDF signature at offset 0, or null. */
function sniffSignature(bytes: Uint8Array): ImageFormat | "pdf" | null {
  if (startsWith(bytes, JPEG)) {
    return "jpeg";
  }
  if (startsWith(bytes, PNG)) {
    return "png";
  }
  if (startsWith(bytes, GIF87) || startsWith(bytes, GIF89)) {
    return "gif";
  }
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) {
    return "webp";
  }
  if (startsWith(bytes, PDF)) {
    return "pdf";
  }
  return null;
}

// The part each Office format cannot be without, next to `[Content_Types].xml`
// which every OOXML package has.
const MAIN_PARTS: Record<OfficeFormat, string> = {
  docx: "word/document.xml",
  pptx: "ppt/presentation.xml",
  xlsx: "xl/workbook.xml",
};

const ZIP_REFUSALS: Record<ZipError["reason"], Detection & { ok: false }> = {
  invalid: { ok: false, code: "invalid_file" },
  too_many_entries: { ok: false, code: "invalid_file" },
  zip64: { ok: false, code: "invalid_file" },
  multi_disk: { ok: false, code: "invalid_file" },
  too_large: { ok: false, code: "too_large" },
  encrypted: { ok: false, code: "encrypted_file" },
};

function detectZip(bytes: Uint8Array): Detection {
  let zip: ZipDirectory;
  try {
    zip = readZipDirectory(bytes);
  } catch (error) {
    if (error instanceof ZipError) {
      return ZIP_REFUSALS[error.reason];
    }
    throw error;
  }
  if (!zip.find("[Content_Types].xml")) {
    return { ok: false, code: "unsupported_type" };
  }
  const formats = (Object.keys(MAIN_PARTS) as OfficeFormat[]).filter(
    (format) => zip.find(MAIN_PARTS[format]) !== null,
  );
  const [format, ...others] = formats;
  if (format === undefined) {
    // An OOXML package of another kind (a Visio drawing, an XPS file…).
    return { ok: false, code: "unsupported_type" };
  }
  if (others.length > 0) {
    // Both a document and a presentation: built to confuse, not by Office.
    return { ok: false, code: "invalid_file" };
  }
  return { ok: true, kind: "office", format, zip };
}

// A Compound File Binary directory entry is 128 bytes: the name in UTF-16LE
// (64 bytes, NUL-terminated), its length in bytes including the NUL, then
// the object type (2 = stream).
const DIRECTORY_ENTRY = 128;
const ENCRYPTED_PACKAGE = new Uint8Array(
  Buffer.from("EncryptedPackage", "utf16le"),
);
const STREAM = 2;

/**
 * Whether a Compound File (the OLE container of legacy Office files, and of
 * password-protected modern ones) holds an `EncryptedPackage` stream. It
 * scans every 128-byte slot after the 512-byte header rather than following
 * the sector chains: directory sectors are always slot-aligned, and a match
 * needs the exact name, length field and type, so ordinary content does not
 * pass for one.
 */
export function isEncryptedOfficeFile(bytes: Uint8Array): boolean {
  if (!startsWith(bytes, CFB)) {
    return false;
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLength = ENCRYPTED_PACKAGE.byteLength + 2;
  for (
    let offset = 512;
    offset + DIRECTORY_ENTRY <= bytes.byteLength;
    offset += DIRECTORY_ENTRY
  ) {
    if (
      data.getUint16(offset + 64, true) === nameLength &&
      bytes[offset + 66] === STREAM &&
      startsWith(bytes, [...ENCRYPTED_PACKAGE, 0, 0], offset)
    ) {
      return true;
    }
  }
  return false;
}

const isTextFormat = (format: DocumentFormat | null): format is TextFormat =>
  (TEXT_FORMATS as readonly (DocumentFormat | null)[]).includes(format);

/**
 * What an upload is, judged by its bytes (and, for text formats only, by
 * its name; see the top of this file). Signatures must be at offset 0: a
 * file that only contains an image or PDF further in (a polyglot) is
 * refused.
 */
export function detectFileType(bytes: Uint8Array, filename: string): Detection {
  if (bytes.byteLength === 0) {
    return { ok: false, code: "empty_file" };
  }
  const signature = sniffSignature(bytes);
  if (signature === "pdf") {
    return { ok: true, kind: "pdf" };
  }
  if (signature !== null) {
    return { ok: true, kind: "image", format: signature };
  }
  if (isZip(bytes)) {
    return detectZip(bytes);
  }
  if (startsWith(bytes, CFB)) {
    // Legacy .doc/.xls/.ppt are refused as a type; a password-protected
    // .docx/.xlsx/.pptx is an encrypted package inside the same container.
    return isEncryptedOfficeFile(bytes)
      ? { ok: false, code: "encrypted_file" }
      : { ok: false, code: "unsupported_type" };
  }
  const format = documentFormatOfName(filename);
  if (isTextFormat(format)) {
    const decoded = decodeText(bytes);
    if (decoded.ok) {
      return { ok: true, kind: "text", format, text: decoded.text };
    }
    return {
      ok: false,
      code: decoded.code === "empty" ? "empty_file" : "unsupported_type",
    };
  }
  return { ok: false, code: "unsupported_type" };
}

export type PdfCheck = "ok" | "invalid" | "encrypted";

// The trailer (`startxref` and `%%EOF`) sits at the very end of a PDF; allow
// some trailing whitespace or junk that real-world writers leave behind.
const TRAILER_WINDOW = 2048;
const decoder = new TextDecoder("latin1");

/**
 * Cheap structural checks for an uploaded PDF, without a PDF parser:
 * a `%PDF-1.x`/`%PDF-2.x` header at byte 0, a `startxref` and `%%EOF`
 * trailer at the end, and no `/Encrypt` dictionary (an encrypted PDF cannot
 * be read by the model). This rejects truncated, renamed and encrypted
 * files; it does not prove the PDF is well formed.
 */
export function checkPdf(bytes: Uint8Array): PdfCheck {
  const head = decoder.decode(bytes.subarray(0, 16));
  if (!/^%PDF-[12]\.\d/.test(head)) {
    return "invalid";
  }
  const tail = decoder.decode(
    bytes.subarray(Math.max(0, bytes.byteLength - TRAILER_WINDOW)),
  );
  const eof = tail.lastIndexOf("%%EOF");
  if (eof < 0 || tail.lastIndexOf("startxref", eof) < 0) {
    return "invalid";
  }
  if (
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(
      "/Encrypt",
    )
  ) {
    return "encrypted";
  }
  return "ok";
}

/*
 * File type detection from content. The client's filename and MIME type are
 * never consulted. Pure functions, so they can be unit tested.
 */

export type SniffedType = "jpeg" | "png" | "gif" | "webp" | "pdf";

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

/**
 * The type of a file judged by its first bytes, or null when it is none of
 * the allowed types. The signature must be at offset 0: a file that only
 * contains an image or PDF further in (a polyglot) is refused.
 */
export function sniffFileType(bytes: Uint8Array): SniffedType | null {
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

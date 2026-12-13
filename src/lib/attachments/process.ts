import "server-only";
import sharp from "sharp";
import {
  MAX_IMAGE_EDGE,
  MAX_PDF_BYTES,
  MAX_STORED_IMAGE_BYTES,
  THUMBNAIL_EDGE,
} from "@/lib/attachments/limits";
import { checkPdf, sniffFileType } from "@/lib/attachments/sniff";
import { inspectImage, untrustedImageOptions } from "@/lib/images/inspect";

/*
 * Turns an uploaded file into what we store. The type comes from the bytes
 * (`sniffFileType`) and, for images, must agree with what sharp decodes.
 *
 * - Images are decoded and re-encoded to WebP: EXIF/GPS and every other
 *   metadata block, plus anything appended after the image data (an HTML or
 *   PDF polyglot tail), are dropped. EXIF orientation is applied first. The
 *   longest edge is scaled down to 2576 px. Animated GIFs and WebPs keep
 *   only their first frame, which is all Claude reads anyway.
 * - PDFs cannot be re-encoded and are stored byte for byte after cheap
 *   structural checks; they are only ever served as downloads.
 */

export type AttachmentRejection =
  | "empty_file"
  | "too_large"
  | "too_many_pixels"
  | "unsupported_type"
  | "invalid_file"
  | "encrypted_pdf";

export class AttachmentError extends Error {
  readonly code: AttachmentRejection;
  constructor(code: AttachmentRejection) {
    super(`Attachment rejected: ${code}`);
    this.name = "AttachmentError";
    this.code = code;
  }
}

export type ProcessedAttachment = {
  kind: "image" | "pdf";
  data: Uint8Array;
  mediaType: "image/webp" | "application/pdf";
  /** File extension matching `mediaType`, without the dot. */
  extension: "webp" | "pdf";
  width: number | null;
  height: number | null;
  /** The source had more than one frame; only the first was kept. */
  animated: boolean;
  thumbnail: Uint8Array | null;
};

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
  sniffed: string,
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
          extension: "webp",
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

function processPdf(input: Uint8Array): ProcessedAttachment {
  if (input.byteLength > MAX_PDF_BYTES) {
    throw new AttachmentError("too_large");
  }
  const check = checkPdf(input);
  if (check !== "ok") {
    throw new AttachmentError(
      check === "encrypted" ? "encrypted_pdf" : "invalid_file",
    );
  }
  return {
    kind: "pdf",
    data: input,
    mediaType: "application/pdf",
    extension: "pdf",
    width: null,
    height: null,
    animated: false,
    thumbnail: null,
  };
}

/** Validate and convert an upload. Throws `AttachmentError`. */
export async function processAttachment(
  input: Uint8Array,
): Promise<ProcessedAttachment> {
  if (input.byteLength === 0) {
    throw new AttachmentError("empty_file");
  }
  const sniffed = sniffFileType(input);
  if (sniffed === null) {
    throw new AttachmentError("unsupported_type");
  }
  if (sniffed === "pdf") {
    return processPdf(input);
  }
  return processImage(input, sniffed);
}

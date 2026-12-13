import "server-only";
import sharp, { type Metadata, type SharpOptions } from "sharp";

/** Largest upload we accept, before decoding. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** Avatars are stored as this many pixels square. */
const AVATAR_SIZE = 512;
export const AVATAR_CONTENT_TYPE = "image/webp";

/**
 * Decompression-bomb guard: sharp refuses to decode anything with more
 * pixels than this (a 5 MB PNG can claim 50,000 × 50,000). 40 MP covers any
 * phone photo.
 */
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_DIMENSION = 12_000;

/**
 * Formats we decode. Decided by sharp from the bytes themselves, never from
 * the file name or the client's MIME type. SVG (scriptable), TIFF, PDF and
 * raw formats are refused.
 */
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "gif", "avif", "heif"]);

export type AvatarImageErrorCode = "too_large" | "unsupported" | "invalid";

export class AvatarImageError extends Error {
  readonly code: AvatarImageErrorCode;
  constructor(code: AvatarImageErrorCode) {
    super(`Avatar image rejected: ${code}`);
    this.name = "AvatarImageError";
    this.code = code;
  }
}

/** User-facing text for each rejection; never echoes the input. */
export const avatarErrorMessages: Record<AvatarImageErrorCode, string> = {
  too_large: "That photo is larger than 5 MB.",
  unsupported: "Use a JPEG, PNG, WebP, GIF, AVIF or HEIC photo.",
  invalid: "That file could not be read as a photo.",
};

/**
 * Validate an uploaded photo and turn it into a 512 px square WebP.
 * Re-encoding drops every byte of the original file, including EXIF/GPS
 * metadata and anything appended after the image data. Animated images keep
 * only their first frame. Throws `AvatarImageError`.
 */
export async function processAvatar(input: Uint8Array): Promise<Buffer> {
  if (input.byteLength === 0) {
    throw new AvatarImageError("invalid");
  }
  if (input.byteLength > AVATAR_MAX_BYTES) {
    throw new AvatarImageError("too_large");
  }

  const options: SharpOptions = {
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: "error",
    animated: false,
    sequentialRead: true,
  };

  let metadata: Metadata;
  try {
    metadata = await sharp(input, options).metadata();
  } catch {
    throw new AvatarImageError("invalid");
  }
  if (!(metadata.format && ALLOWED_FORMATS.has(metadata.format))) {
    throw new AvatarImageError("unsupported");
  }
  const { width, height } = metadata;
  if (
    !(width && height) ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_INPUT_PIXELS
  ) {
    throw new AvatarImageError(width && height ? "too_large" : "invalid");
  }

  try {
    return await sharp(input, options)
      .rotate() // apply the EXIF orientation before it is stripped
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "centre" })
      .webp({ quality: 85 })
      .timeout({ seconds: 10 })
      .toBuffer();
  } catch {
    throw new AvatarImageError("invalid");
  }
}

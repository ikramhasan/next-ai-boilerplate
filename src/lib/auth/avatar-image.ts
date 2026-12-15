import "server-only";
import sharp from "sharp";
import { type MessageKey, messageKey } from "@/i18n/keys";
import { inspectImage, untrustedImageOptions } from "@/lib/images/inspect";

/** Largest upload we accept, before decoding. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** Avatars are stored as this many pixels square. */
const AVATAR_SIZE = 512;
export const AVATAR_CONTENT_TYPE = "image/webp";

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

/** The user-facing text for each rejection (a message key); never echoes the input. */
export const avatarErrorKeys: Record<AvatarImageErrorCode, MessageKey> = {
  too_large: messageKey("auth.photo.errors.tooLarge"),
  unsupported: messageKey("auth.photo.errors.unsupported"),
  invalid: messageKey("auth.photo.errors.invalid"),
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

  const inspected = await inspectImage(input, ALLOWED_FORMATS);
  if (!inspected.ok) {
    throw new AvatarImageError(inspected.code);
  }

  try {
    return await sharp(input, untrustedImageOptions)
      .rotate() // apply the EXIF orientation before it is stripped
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "centre" })
      .webp({ quality: 85 })
      .timeout({ seconds: 10 })
      .toBuffer();
  } catch {
    throw new AvatarImageError("invalid");
  }
}

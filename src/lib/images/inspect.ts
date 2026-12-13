import "server-only";
import sharp, { type Metadata, type SharpOptions } from "sharp";

/*
 * The first step of every user image upload (avatars, chat attachments):
 * let sharp read the header from the bytes themselves, never the file name
 * or the client's MIME type, and refuse anything outside an allowlist or
 * above the decompression-bomb limits before a single pixel is decoded.
 */

/**
 * Decompression-bomb guard: sharp refuses to decode anything with more
 * pixels than this (a 5 MB PNG can claim 50,000 × 50,000). 40 MP covers any
 * phone photo.
 */
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_DIMENSION = 12_000;

/**
 * Options for every sharp instance that reads untrusted bytes: the pixel
 * limit, failing on corrupt data, and only the first frame of an animation.
 */
export const untrustedImageOptions: SharpOptions = {
  limitInputPixels: MAX_INPUT_PIXELS,
  failOn: "error",
  animated: false,
  sequentialRead: true,
};

type ImageRejection = "too_large" | "unsupported" | "invalid";

export type InspectedImage =
  | { ok: true; metadata: Metadata; width: number; height: number }
  | { ok: false; code: ImageRejection };

/**
 * Read an untrusted image's header. `invalid` when sharp cannot read it,
 * `unsupported` when its real format is not in `formats` (sharp's names:
 * `jpeg`, `png`, `webp`, `gif`, ...), `too_large` above the pixel limits.
 */
export async function inspectImage(
  input: Uint8Array,
  formats: ReadonlySet<string>,
): Promise<InspectedImage> {
  if (input.byteLength === 0) {
    return { ok: false, code: "invalid" };
  }
  let metadata: Metadata;
  try {
    metadata = await sharp(input, untrustedImageOptions).metadata();
  } catch (error) {
    // sharp checks `limitInputPixels` while reading the header.
    const overLimit =
      error instanceof Error && /pixel limit/i.test(error.message);
    return { ok: false, code: overLimit ? "too_large" : "invalid" };
  }
  if (!(metadata.format && formats.has(metadata.format))) {
    return { ok: false, code: "unsupported" };
  }
  const { width, height } = metadata;
  if (!(width && height)) {
    return { ok: false, code: "invalid" };
  }
  if (
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width * height > MAX_INPUT_PIXELS
  ) {
    return { ok: false, code: "too_large" };
  }
  return { ok: true, metadata, width, height };
}

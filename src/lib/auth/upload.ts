import "server-only";
import type { Locale } from "@/i18n/config";
import type { MessageKey } from "@/i18n/keys";
import { translateKey } from "@/i18n/server";
import {
  AVATAR_MAX_BYTES,
  AvatarImageError,
  avatarErrorKeys,
  processAvatar,
} from "@/lib/auth/avatar-image";

/*
 * Shared request plumbing for the two routes that accept a photo (sign-up
 * and the avatar upload). Both answer with small JSON bodies and never echo
 * the input. An `error` code says what went wrong; `message`, when there is
 * one, is the same in the requester's language (the page they are on).
 */

/** One message, by its full key, in `locale`. */
export function translate(
  locale: Locale,
  key: MessageKey,
  values?: Record<string, string | number>,
): string {
  return translateKey(locale, key, values) ?? key;
}

export function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  headers?: HeadersInit,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/** The photo plus form fields and multipart overhead. */
export const MAX_PHOTO_FORM_BYTES = AVATAR_MAX_BYTES + 64 * 1024;

/**
 * Parse a multipart body of at most `maxBytes`. The size is checked from
 * `Content-Length` before reading anything (Node stops reading at the
 * declared length, so a client cannot send more than it declared). Returns
 * the form, or the error response to send.
 */
export async function readMultipart(
  request: Request,
  maxBytes: number,
  locale: Locale,
): Promise<FormData | Response> {
  const length = request.headers.get("content-length");
  const declared = length === null ? Number.NaN : Number(length);
  if (!Number.isFinite(declared) || declared <= 0) {
    return jsonResponse(411, { error: "length_required" });
  }
  if (declared > maxBytes) {
    return jsonResponse(413, {
      error: "too_large",
      field: "photo",
      message: translate(locale, avatarErrorKeys.too_large),
    });
  }
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return jsonResponse(415, { error: "unsupported_media_type" });
  }
  try {
    return await request.formData();
  } catch {
    return jsonResponse(400, { error: "invalid_form" });
  }
}

function photoError(
  code: "invalid" | "too_large" | "unsupported",
  locale: Locale,
) {
  return jsonResponse(400, {
    error: `photo_${code}`,
    field: "photo",
    message: translate(locale, avatarErrorKeys[code]),
  });
}

/**
 * The `photo` field, decoded and re-encoded (see `processAvatar`). Null when
 * the field is absent and `required` is false; an error response when it is
 * not a usable image.
 */
export async function readPhoto(
  form: FormData,
  { required, locale }: { required: boolean; locale: Locale },
): Promise<Buffer | null | Response> {
  const photo = form.get("photo");
  if (photo === null || photo === "") {
    return required ? photoError("invalid", locale) : null;
  }
  if (!(photo instanceof File) || photo.size === 0) {
    return photoError("invalid", locale);
  }
  if (photo.size > AVATAR_MAX_BYTES) {
    return photoError("too_large", locale);
  }
  try {
    return await processAvatar(new Uint8Array(await photo.arrayBuffer()));
  } catch (error) {
    if (error instanceof AvatarImageError) {
      return photoError(error.code, locale);
    }
    throw error;
  }
}

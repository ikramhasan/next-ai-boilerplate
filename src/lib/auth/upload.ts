import "server-only";
import {
  AVATAR_MAX_BYTES,
  AvatarImageError,
  avatarErrorMessages,
  processAvatar,
} from "@/lib/auth/avatar-image";

/*
 * Shared request plumbing for the two routes that accept a photo (sign-up
 * and the avatar upload). Both answer with small JSON bodies and never echo
 * the input.
 */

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
      message: avatarErrorMessages.too_large,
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

function photoError(code: "invalid" | "too_large" | "unsupported") {
  return jsonResponse(400, {
    error: `photo_${code}`,
    field: "photo",
    message: avatarErrorMessages[code],
  });
}

/**
 * The `photo` field, decoded and re-encoded (see `processAvatar`). Null when
 * the field is absent and `required` is false; an error response when it is
 * not a usable image.
 */
export async function readPhoto(
  form: FormData,
  { required }: { required: boolean },
): Promise<Buffer | null | Response> {
  const photo = form.get("photo");
  if (photo === null || photo === "") {
    return required ? photoError("invalid") : null;
  }
  if (!(photo instanceof File) || photo.size === 0) {
    return photoError("invalid");
  }
  if (photo.size > AVATAR_MAX_BYTES) {
    return photoError("too_large");
  }
  try {
    return await processAvatar(new Uint8Array(await photo.arrayBuffer()));
  } catch (error) {
    if (error instanceof AvatarImageError) {
      return photoError(error.code);
    }
    throw error;
  }
}

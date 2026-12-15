import { localeOfRequest } from "@/i18n/config";
import { messageKey } from "@/i18n/keys";
import { recordAuthEvent } from "@/lib/auth/audit";
import { getUserAvatar, setUserAvatar } from "@/lib/auth/avatar";
import { AVATAR_CONTENT_TYPE } from "@/lib/auth/avatar-image";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";
import { authRequestHeaders } from "@/lib/auth/session";
import {
  jsonResponse as json,
  MAX_PHOTO_FORM_BYTES,
  readMultipart,
  readPhoto,
  translate,
} from "@/lib/auth/upload";

/*
 * The signed-in user's own profile photo. There is no user id in the URL:
 * the photo served or replaced is always the caller's, taken from the
 * session, so one user can never read or overwrite another's.
 */

export const GET = withUser(async (_request, { user }) => {
  const avatar = await getUserAvatar(user.id);
  if (!avatar) {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const headers = new Headers({
    // We wrote it, so we know the type; never echo a stored one.
    "Content-Type": AVATAR_CONTENT_TYPE,
    // Per-user and private; the `?v=` in `user.image` changes with each new
    // photo, so a short browser cache is safe.
    "Cache-Control": "private, max-age=300",
    "Content-Disposition": "inline",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    Vary: "Cookie",
  });
  if (avatar.contentLength !== undefined) {
    headers.set("Content-Length", String(avatar.contentLength));
  }
  return new Response(avatar.body, { headers });
});

export const POST = withUser(async (request, { user }) => {
  // Error messages in the language of the page that uploads.
  const locale = localeOfRequest(request.headers);
  const limit = await consumeRateLimit(`avatar:${user.id}`, {
    window: 60 * 60,
    max: 30,
  });
  if (!limit.allowed) {
    return json(
      429,
      {
        error: "rate_limited",
        message: translate(locale, messageKey("auth.server.tooManyUploads")),
      },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  const form = await readMultipart(request, MAX_PHOTO_FORM_BYTES, locale);
  if (form instanceof Response) {
    return form;
  }
  const webp = await readPhoto(form, { required: true, locale });
  if (webp instanceof Response) {
    return webp;
  }
  if (!webp) {
    return json(400, { error: "photo_invalid" });
  }
  const image = await setUserAvatar(user.id, webp);
  await recordAuthEvent({
    type: "avatar_changed",
    userId: user.id,
    headers: await authRequestHeaders(),
  });
  return json(200, { ok: true, image });
});

import { json } from "@/lib/attachments/http";
import {
  deleteUnattachedAttachment,
  findServableAttachment,
} from "@/lib/attachments/store";
import { withUser } from "@/lib/auth/route";
import { attachmentDisposition } from "@/lib/http/content-disposition";
import { storedStorageKey } from "@/lib/storage/keys";
import { getObject } from "@/lib/storage/s3";

/*
 * Serve or delete one of the signed-in user's attachments. Every lookup is a
 * single query on (id, user, ready), so an attachment that belongs to
 * someone else, does not exist, is still uploading, or has a malformed id
 * gets the same 404 with the same body.
 *
 * Responses stream from storage through our origin (the CSP allows images
 * only from `'self'`), with the type we stored, `nosniff`, a sandboxing CSP
 * and `Content-Disposition: attachment` for PDFs, so nothing an attacker
 * uploads can run as a document on our origin.
 */

type Context = RouteContext<"/api/attachments/[id]">;

const notFound = () => json(404, { error: "not_found" });

// Stored types we serve as themselves; anything else would be a bug, and is
// served as an opaque download.
const INLINE_TYPES = new Set(["image/webp"]);
const DOWNLOAD_TYPES = new Set(["application/pdf"]);

// Content never changes for an id (a new upload is a new id), so the owner's
// browser may keep it; `private` keeps it out of shared caches.
const CACHE_CONTROL = "private, max-age=31536000, immutable";

function matchesEtag(header: string | null, etag: string): boolean {
  if (header === null) {
    return false;
  }
  return header
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === etag || tag === "*");
}

function servingHeaders(file: {
  mediaType: string;
  filename: string;
  etag: string;
}): Headers {
  const inline = INLINE_TYPES.has(file.mediaType);
  const type =
    inline || DOWNLOAD_TYPES.has(file.mediaType)
      ? file.mediaType
      : "application/octet-stream";
  return new Headers({
    "Content-Type": type,
    "Content-Disposition": inline
      ? "inline"
      : attachmentDisposition(file.filename),
    "Cache-Control": CACHE_CONTROL,
    ETag: file.etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    Vary: "Cookie",
  });
}

export const GET = withUser<Context>(async (request, { params, user }) => {
  const { id } = await params;
  const variant = new URL(request.url).searchParams.get("variant");
  if (variant !== null && variant !== "thumbnail") {
    return notFound();
  }
  const row = await findServableAttachment({ id, userId: user.id });
  if (!row) {
    return notFound();
  }
  const thumbnail = variant === "thumbnail";
  const key = thumbnail ? row.thumbnailKey : row.storageKey;
  if (!key) {
    return notFound();
  }
  const headers = servingHeaders({
    mediaType: thumbnail ? "image/webp" : row.mediaType,
    filename: row.filename,
    etag: `"${row.contentHash}${thumbnail ? "-thumbnail" : ""}"`,
  });
  if (
    matchesEtag(request.headers.get("if-none-match"), headers.get("ETag") ?? "")
  ) {
    return new Response(null, { status: 304, headers });
  }
  const object = await getObject(storedStorageKey(key));
  if (!object) {
    return notFound();
  }
  if (object.contentLength !== undefined) {
    headers.set("Content-Length", String(object.contentLength));
  }
  return new Response(object.body, { headers });
});

export const DELETE = withUser<Context>(async (_request, { params, user }) => {
  const { id } = await params;
  const result = await deleteUnattachedAttachment({ id, userId: user.id });
  if (result === "not_found") {
    return notFound();
  }
  if (result === "attached") {
    return json(409, { error: "attached" });
  }
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
});

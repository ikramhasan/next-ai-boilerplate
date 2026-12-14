import {
  DOCUMENT_TYPES,
  documentFormatOfName,
} from "@/lib/attachments/file-types";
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
 * The download is what the user attached: the kept upload when there is one
 * (Word, PowerPoint, Excel, re-encoded text), else the stored object.
 * Responses stream from storage through our origin (the CSP allows images
 * only from `'self'`), with a type we chose, `nosniff`, a sandboxing CSP,
 * and `Content-Disposition: attachment` for everything but our own WebP
 * images, so nothing an attacker uploads can run as a document on our
 * origin.
 */

type Context = RouteContext<"/api/attachments/[id]">;

const notFound = () => json(404, { error: "not_found" });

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

type Served = {
  key: string;
  contentType: string;
  /** Only our re-encoded WebP images and thumbnails are shown inline. */
  inline: boolean;
  etag: string;
};

/** The upload's media type, from the stored name's (server-chosen) extension. */
function documentType(filename: string): string | null {
  const format = documentFormatOfName(filename);
  return format ? DOCUMENT_TYPES[format].mediaType : null;
}

function pickObject(
  row: NonNullable<Awaited<ReturnType<typeof findServableAttachment>>>,
  thumbnail: boolean,
): Served | null {
  if (thumbnail) {
    return row.thumbnailKey
      ? {
          key: row.thumbnailKey,
          contentType: "image/webp",
          inline: true,
          etag: `"${row.contentHash}-thumbnail"`,
        }
      : null;
  }
  if (row.originalKey) {
    return {
      key: row.originalKey,
      contentType: documentType(row.filename) ?? "application/octet-stream",
      inline: false,
      etag: `"${row.contentHash}-original"`,
    };
  }
  const etag = `"${row.contentHash}"`;
  switch (row.mediaType) {
    case "image/webp":
      return {
        key: row.storageKey,
        contentType: "image/webp",
        inline: true,
        etag,
      };
    case "application/pdf":
      return {
        key: row.storageKey,
        contentType: "application/pdf",
        inline: false,
        etag,
      };
    case "text/plain":
      // Text stored as uploaded (UTF-8): a download, never a page.
      return {
        key: row.storageKey,
        contentType: `${documentType(row.filename) ?? "text/plain"}; charset=utf-8`,
        inline: false,
        etag,
      };
    default:
      // Anything else would be a bug; serve it as an opaque download.
      return {
        key: row.storageKey,
        contentType: "application/octet-stream",
        inline: false,
        etag,
      };
  }
}

function servingHeaders(served: Served, filename: string): Headers {
  return new Headers({
    "Content-Type": served.contentType,
    "Content-Disposition": served.inline
      ? "inline"
      : attachmentDisposition(filename),
    "Cache-Control": CACHE_CONTROL,
    ETag: served.etag,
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
  const served = pickObject(row, variant === "thumbnail");
  if (!served) {
    return notFound();
  }
  const headers = servingHeaders(served, row.filename);
  if (matchesEtag(request.headers.get("if-none-match"), served.etag)) {
    return new Response(null, { status: 304, headers });
  }
  const object = await getObject(storedStorageKey(served.key));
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

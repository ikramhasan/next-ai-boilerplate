import "server-only";
import { attachmentDisposition } from "@/lib/http/content-disposition";
import { storedStorageKey } from "@/lib/storage/keys";
import { getObject } from "@/lib/storage/s3";
import {
  DOCUMENT_TYPES,
  documentFormatOfName,
  RECORDING_TYPES,
  recordingFormatOfName,
} from "./file-types";
import { json } from "./http";
import { ATTACHMENT_CONTENT_SECURITY_POLICY } from "./response-policy";
import type { ServableAttachment } from "./store";

/*
 * Serving a stored attachment, shared by the owner's route
 * (`/api/attachments/<id>`) and the admin's (`/api/admin/users/<id>/chats/
 * <chatId>/attachments/<attachmentId>`). The caller has already decided who
 * may see the row; this picks the object and answers.
 *
 * The download is what the user attached: the kept upload when there is one
 * (Word, PowerPoint, Excel, re-encoded text, audio and video), else the
 * stored object.
 * Responses stream from storage through our origin (the CSP allows images
 * only from `'self'`), with a type we chose, `nosniff`, a sandboxing CSP,
 * and `Content-Disposition: attachment` for everything but our own WebP
 * images, so nothing an attacker uploads can run as a document on our
 * origin.
 */

/** The same 404, with the same body, for every reason. */
export const attachmentNotFound = () => json(404, { error: "not_found" });

/** `?variant=`: the full object, or an image's thumbnail; anything else is a 404. */
export function attachmentVariant(
  request: Request,
): "full" | "thumbnail" | null {
  const variant = new URL(request.url).searchParams.get("variant");
  if (variant === null) {
    return "full";
  }
  return variant === "thumbnail" ? "thumbnail" : null;
}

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

/**
 * The upload's media type, from the stored name's (server-chosen) extension.
 * What a browser would run as a page is named plain text: one more reason,
 * besides the download and the sandbox, why it never does.
 */
function documentType(filename: string): string | null {
  const format = documentFormatOfName(filename);
  if (format === "html" || format === "xml") {
    return "text/plain";
  }
  if (format) {
    return DOCUMENT_TYPES[format].mediaType;
  }
  const recording = recordingFormatOfName(filename);
  return recording ? RECORDING_TYPES[recording].mediaType : null;
}

function pickObject(
  row: ServableAttachment,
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

function servingHeaders(
  served: Served,
  filename: string,
  cacheControl: string,
): Headers {
  return new Headers({
    "Content-Type": served.contentType,
    "Content-Disposition": served.inline
      ? "inline"
      : attachmentDisposition(filename),
    "Cache-Control": cacheControl,
    ETag: served.etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": ATTACHMENT_CONTENT_SECURITY_POLICY,
    "Cross-Origin-Resource-Policy": "same-origin",
    Vary: "Cookie",
  });
}

/**
 * The response for `row` (already authorised): the object or its
 * thumbnail, a 304 when the browser has it, or the 404.
 */
export async function serveAttachment(
  request: Request,
  row: ServableAttachment,
  options: { variant: "full" | "thumbnail"; cacheControl: string },
): Promise<Response> {
  const served = pickObject(row, options.variant === "thumbnail");
  if (!served) {
    return attachmentNotFound();
  }
  const headers = servingHeaders(served, row.filename, options.cacheControl);
  if (matchesEtag(request.headers.get("if-none-match"), served.etag)) {
    return new Response(null, { status: 304, headers });
  }
  const object = await getObject(storedStorageKey(served.key));
  if (!object) {
    return attachmentNotFound();
  }
  if (object.contentLength !== undefined) {
    headers.set("Content-Length", String(object.contentLength));
  }
  return new Response(object.body, { headers });
}

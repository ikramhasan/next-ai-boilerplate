/*
 * Attachment URLs. Pure and client-safe: the UI can import it too.
 *
 * The only URL form is the relative `/api/attachments/<uuid>`, served by our
 * own origin (the CSP allows images only from `'self'`).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ATTACHMENT_PATH =
  /^\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Whether `value` has the shape of an attachment id (lowercase UUID). */
export function isAttachmentId(value: string): boolean {
  return UUID.test(value);
}

/** The URL a message's file part carries for an attachment. */
export function attachmentUrl(id: string): string {
  return `/api/attachments/${id}`;
}

/** The URL of an image attachment's 512 px thumbnail. */
export function attachmentThumbnailUrl(id: string): string {
  return `/api/attachments/${id}?variant=thumbnail`;
}

/**
 * The attachment id in `/api/attachments/<id>`, or null for anything else:
 * absolute URLs, other paths, query strings, fragments, encoded characters,
 * uppercase or malformed ids.
 */
export function attachmentIdFromUrl(url: string): string | null {
  const match = ATTACHMENT_PATH.exec(url);
  return match?.[1] ?? null;
}

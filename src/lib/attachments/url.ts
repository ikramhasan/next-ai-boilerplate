/*
 * Attachment URLs. Pure and client-safe: the UI can import it too.
 *
 * A message's file part carries the relative `/api/attachments/<uuid>`,
 * served by our own origin (the CSP allows images only from `'self'`).
 * Viewers of a shared chat get the share-scoped form below instead.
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

const ATTACHMENT_PATH_IN_TEXT =
  /\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;
const ATTACHMENT_MARKDOWN = new RegExp(
  `!?\\[([^\\]]*)\\]\\(${ATTACHMENT_PATH_IN_TEXT.source}\\)`,
  "g",
);

/** `text` with every attachment address in it replaced (a shared chat). */
export function replaceAttachmentUrls(
  text: string,
  replace: (id: string) => string,
): string {
  return text.replace(ATTACHMENT_PATH_IN_TEXT, (_path, id: string) =>
    replace(id),
  );
}

/** Markdown with files and images named, not linked (an exported chat). */
export function nameAttachments(markdown: string): string {
  return markdown.replace(ATTACHMENT_MARKDOWN, "$1");
}

/*
 * The shared form, for viewers of a shared chat (`src/lib/sharing/`):
 * `/api/share/<shareId>/attachments/<attachmentId>`. The share id scopes the
 * access check; the owner's `/api/attachments/<id>` never reaches a viewer.
 */

const SHARED_ATTACHMENT_PATH =
  /^\/api\/share\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** The URL of a shared chat's image, for its viewers. */
export function sharedAttachmentUrl(
  shareId: string,
  attachmentId: string,
): string {
  return `/api/share/${shareId}/attachments/${attachmentId}`;
}

/** The URL of a shared chat image's 512 px thumbnail. */
export function sharedAttachmentThumbnailUrl(
  shareId: string,
  attachmentId: string,
): string {
  return `${sharedAttachmentUrl(shareId, attachmentId)}?variant=thumbnail`;
}

/**
 * The share and attachment ids in `/api/share/<shareId>/attachments/<id>`,
 * or null for anything else (the same strictness as `attachmentIdFromUrl`:
 * no absolute URLs, query strings, fragments, encoded characters, uppercase
 * or malformed ids).
 */
export function sharedAttachmentFromUrl(
  url: string,
): { shareId: string; attachmentId: string } | null {
  const match = SHARED_ATTACHMENT_PATH.exec(url);
  if (!(match?.[1] && match[2])) {
    return null;
  }
  return { shareId: match[1], attachmentId: match[2] };
}

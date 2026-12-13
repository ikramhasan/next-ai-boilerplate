/*
 * Attachment limits. Client-safe constants: the UI shows them before an
 * upload, the server enforces them.
 */

/** Largest request body `POST /api/attachments` accepts (any type). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** Largest PDF (stored as uploaded). */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

/**
 * Images are re-encoded to WebP no larger than this (Claude's per-image
 * limit is 5 MB).
 */
export const MAX_STORED_IMAGE_BYTES = 5 * 1024 * 1024;

/** Stored images are scaled down so their longest edge is at most this. */
export const MAX_IMAGE_EDGE = 2576;

/** Edge of the stored thumbnail (longest side). */
export const THUMBNAIL_EDGE = 512;

/** Total stored bytes per user, pending uploads included. */
export const ATTACHMENT_QUOTA_BYTES = 1024 * 1024 * 1024;

/** Uploads per user per hour. */
export const UPLOAD_RATE_LIMIT = { window: 60 * 60, max: 100 } as const;

/** Uploads one user may have in flight at once (per server process). */
export const MAX_CONCURRENT_UPLOADS = 4;

/** Attachments one message may carry. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

/** Unattached uploads older than this are removed by the cleanup job. */
export const UNATTACHED_TTL_MS = 24 * 60 * 60 * 1000;

/** Longest stored filename, in characters. */
export const MAX_FILENAME_LENGTH = 200;

/** Types a user may pick; for the file input's `accept` attribute. */
export const ACCEPTED_UPLOAD_TYPES =
  "image/jpeg,image/png,image/webp,image/gif,application/pdf";

/*
 * Attachment limits. Client-safe constants: the UI shows them before an
 * upload, the server enforces them.
 */

/** Largest request body `POST /api/attachments` accepts (any type). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * Largest audio or video file. It goes up in parts and is streamed on from
 * storage, so no request and no buffer ever holds it whole.
 */
export const MAX_RECORDING_BYTES = 500 * 1024 * 1024;

/**
 * Bytes of one part of a recording's upload (the last may be shorter):
 * above S3's 5 MiB minimum, far below Cloudflare's 100 MB request limit,
 * and what the server holds in memory per part in flight.
 */
export const RECORDING_PART_BYTES = 8 * 1024 * 1024;

/**
 * Longest recording, in seconds (3 hours). At speaking pace its transcript
 * still fits `MAX_TEXT_BYTES` in scripts that take three bytes a letter, so
 * the model reads all of it; the provider's own limit is 5 hours.
 */
export const MAX_RECORDING_SECONDS = 3 * 60 * 60;

/**
 * Recordings of one user being transcribed at once. The browser holds the
 * rest back until one is done.
 */
export const MAX_ACTIVE_TRANSCRIPTIONS = 4;

/**
 * A recording's upload that got no part for this long was given up: it is
 * dropped when the user opens another one. Four parts sharing 1 Mbit/s take
 * under five minutes each.
 */
export const RECORDING_IDLE_MS = 15 * 60 * 1000;

/** Largest PDF (stored as uploaded). */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

/**
 * Most pages one PDF may have, whether uploaded or converted from Word or
 * PowerPoint. Claude reads every page as text plus an image (roughly 3,000
 * to 4,500 tokens a page), on every turn.
 */
export const MAX_PDF_PAGES = 100;

/**
 * Most text (UTF-8 bytes, about 100,000 tokens) the model reads from one
 * spreadsheet or text file. A longer file is cut at a line and says so, to
 * the model in the text and to the user on the upload.
 */
export const MAX_TEXT_BYTES = 400 * 1024;

/**
 * Longest the app waits for the document converter, waiting for a free slot
 * included. The converter's own limit is 60 seconds (docker-compose.yml).
 */
export const CONVERSION_TIMEOUT_MS = 70_000;

/** Converter requests in flight at once, per server process. */
export const MAX_CONCURRENT_CONVERSIONS = 2;

/**
 * Most entries an Office file (a ZIP archive) may list. Real documents have
 * tens to a few thousand; the cap refuses archives built to exhaust a reader.
 */
export const MAX_ARCHIVE_ENTRIES = 10_000;

/**
 * Most bytes an Office file's entries may declare unpacked, all together.
 * XML packs about ten to one, so this leaves room for any real 20 MB file
 * and refuses a "zip bomb" before a byte is inflated. A file that declares
 * less than it holds is caught while it is read.
 */
export const MAX_ARCHIVE_UNPACKED_BYTES = 512 * 1024 * 1024;

/**
 * Most markup (the XML parts, unpacked) a Word or PowerPoint file may hold
 * to be converted. The converter's memory grows with it, measured at about
 * 110 MB per MB of markup, and it has 2 GB (docker-compose.yml); a file with
 * more is refused before it is sent. Real documents are far below: 100 pages
 * of dense tables is under 1 MB.
 */
export const MAX_CONVERSION_MARKUP_BYTES = 8 * 1024 * 1024;

/**
 * Longest the app spends reading one spreadsheet into text. The reader
 * yields between chunks, so other requests keep running meanwhile.
 */
export const SPREADSHEET_READ_TIMEOUT_MS = 20_000;

/**
 * Most bytes the spreadsheet reader inflates of a workbook's small parts
 * (the sheet list, its relationships, the styles), each.
 */
export const MAX_SPREADSHEET_PART_BYTES = 32 * 1024 * 1024;

/**
 * Shared strings (a workbook's table of distinct cell texts) the reader
 * keeps: at most this many, of at most this many characters together. A
 * cell that needs a string beyond them ends the text there, marked as cut.
 */
export const MAX_SHARED_STRINGS = 200_000;
export const MAX_SHARED_STRING_CHARS = 4_000_000;

/**
 * PDF pages one conversation may carry in total. Claude accepts 600 per
 * request, and every turn resends them all.
 */
export const MAX_CONVERSATION_PDF_PAGES = 500;

/**
 * Attachment bytes (as the model reads them) one conversation may carry in
 * total. They are sent inline, base64, on every turn; Claude's request limit
 * is 128 MB.
 */
export const MAX_CONVERSATION_ATTACHMENT_BYTES = 60 * 1024 * 1024;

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

/**
 * Requests per user per hour to start transcribing: a recording that waits
 * for its turn asks every 30 seconds.
 */
export const TRANSCRIBE_RATE_LIMIT = { window: 60 * 60, max: 1200 } as const;

/** Parts of recordings per user per hour: 100 of the largest, and retries. */
export const RECORDING_PART_RATE_LIMIT = {
  window: 60 * 60,
  max: 8000,
} as const;

/** How often one recording's transcription may fail before it is final. */
export const MAX_TRANSCRIPTION_FAILURES = 5;

/** Uploads one user may have in flight at once (per server process). */
export const MAX_CONCURRENT_UPLOADS = 4;

/** Attachments one message may carry. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

/** Unattached uploads older than this are removed by the cleanup job. */
export const UNATTACHED_TTL_MS = 24 * 60 * 60 * 1000;

/** Longest stored filename, in characters. */
export const MAX_FILENAME_LENGTH = 200;

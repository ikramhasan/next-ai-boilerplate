import { trackFeature } from "@/lib/analytics/server";
import { sanitizeFilename } from "@/lib/attachments/filename";
import {
  acquireUploadSlot,
  BodyError,
  declaredLength,
  filenameHeader,
  json,
  readBody,
} from "@/lib/attachments/http";
import {
  ATTACHMENT_QUOTA_BYTES,
  MAX_CONCURRENT_UPLOADS,
  MAX_STORED_IMAGE_BYTES,
  MAX_UPLOAD_BYTES,
  UPLOAD_RATE_LIMIT,
} from "@/lib/attachments/limits";
import { AttachmentError, processAttachment } from "@/lib/attachments/process";
import {
  attachmentBytesUsed,
  createAttachment,
  QuotaExceededError,
} from "@/lib/attachments/store";
import { attachmentThumbnailUrl, attachmentUrl } from "@/lib/attachments/url";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";

/*
 * Upload one chat attachment: the raw file as the request body (see
 * `@/lib/attachments/http` for why not multipart), its name percent-encoded
 * in `X-Filename`. The type is decided from the bytes (the name only tells
 * the text formats apart); images are re-encoded, PDFs checked and stored
 * as-is, Word and PowerPoint converted to PDF, spreadsheets and text files
 * stored as text (`@/lib/attachments/process`). Responses never echo input.
 *
 * `mediaType` in the response is the upload's type (what the message's file
 * part carries); `pages` is the page count of the PDF the model reads, and
 * `truncated` says a spreadsheet or text file was cut to size.
 */

const statusFor: Record<AttachmentError["code"], number> = {
  empty_file: 400,
  invalid_file: 400,
  encrypted_pdf: 400,
  encrypted_file: 400,
  unsupported_type: 415,
  too_large: 413,
  too_many_pixels: 413,
  too_many_pages: 413,
  conversion_failed: 422,
  conversion_timeout: 422,
  converter_busy: 503,
  converter_unavailable: 503,
};

// Seconds a client should wait before retrying, for the codes worth a retry.
const retryAfter: Partial<Record<AttachmentError["code"], string>> = {
  converter_busy: "10",
  converter_unavailable: "30",
};

/** The checks that need no body: an error response, or what to read. */
async function preflight(
  request: Request,
  userId: string,
): Promise<Response | { length: number; rawFilename: string }> {
  const limit = await consumeRateLimit(
    `attachments:upload:${userId}`,
    UPLOAD_RATE_LIMIT,
  );
  if (!limit.allowed) {
    return json(
      429,
      { error: "rate_limited" },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  const length = declaredLength(request);
  if (length === null) {
    return json(411, { error: "length_required" });
  }
  if (length === 0) {
    return json(400, { error: "empty_file" });
  }
  if (length > MAX_UPLOAD_BYTES) {
    return json(413, { error: "too_large" });
  }
  const rawFilename = filenameHeader(request);
  if (rawFilename === null) {
    return json(400, { error: "invalid_filename" });
  }
  // Cheap early refusal before reading the body; the real check is atomic,
  // after processing (an image can shrink, so assume its smallest cap).
  const used = await attachmentBytesUsed(userId);
  if (
    used + Math.min(length, MAX_STORED_IMAGE_BYTES) >
    ATTACHMENT_QUOTA_BYTES
  ) {
    return json(413, { error: "quota_exceeded" });
  }
  return { length, rawFilename };
}

function rejection(error: unknown): Response {
  if (error instanceof BodyError) {
    return error.code === "too_large"
      ? json(413, { error: "too_large" })
      : json(400, { error: "invalid_body" });
  }
  if (error instanceof AttachmentError) {
    const retry = retryAfter[error.code];
    return json(
      statusFor[error.code],
      { error: error.code },
      retry ? { "Retry-After": retry } : undefined,
    );
  }
  if (error instanceof QuotaExceededError) {
    return json(413, { error: "quota_exceeded" });
  }
  throw error;
}

export const POST = withUser(async (request, { user }) => {
  const checked = await preflight(request, user.id);
  if (checked instanceof Response) {
    return checked;
  }
  const release = acquireUploadSlot(user.id, MAX_CONCURRENT_UPLOADS);
  if (!release) {
    return json(429, { error: "too_many_uploads" }, { "Retry-After": "5" });
  }
  try {
    const body = await readBody(request, checked.length);
    const file = await processAttachment(body, checked.rawFilename);
    const created = await createAttachment({
      userId: user.id,
      file,
      filename: sanitizeFilename(checked.rawFilename, file.extension),
    });
    trackFeature(user.id, "attachment");
    return json(201, {
      id: created.id,
      url: attachmentUrl(created.id),
      thumbnailUrl: created.hasThumbnail
        ? attachmentThumbnailUrl(created.id)
        : null,
      mediaType: created.mediaType,
      size: created.size,
      pages: created.pageCount,
      truncated: created.truncated,
      width: created.width,
      height: created.height,
      filename: created.filename,
      animated: created.animated,
    });
  } catch (error) {
    return rejection(error);
  } finally {
    release();
  }
});

import {
  ACCEPTED_UPLOAD_TYPES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_UPLOAD_BYTES,
} from "@/lib/attachments/limits";

/*
 * Attachment uploads from the composer: checked here first (type, size,
 * count) so a wrong file fails at once with a clear reason, then sent one
 * per request to `POST /api/attachments` with XHR (fetch has no upload
 * progress). Errors from the server map to one sentence each.
 */

export interface UploadedAttachment {
  id: string;
  url: string;
  thumbnailUrl: string | null;
  mediaType: string;
  size: number;
  width: number | null;
  height: number | null;
  filename: string;
}

const ACCEPTED = new Set(ACCEPTED_UPLOAD_TYPES.split(","));

const SERVER_ERRORS: Record<string, string> = {
  empty_file: "The file is empty.",
  invalid_file: "The file is damaged or not what its name says.",
  encrypted_pdf: "Password-protected PDFs can't be read.",
  invalid_body: "The upload was interrupted.",
  invalid_filename: "The file name isn't allowed.",
  length_required: "The upload was interrupted.",
  too_large: "Larger than 20 MB.",
  too_many_pixels: "The image is too large (too many pixels).",
  quota_exceeded: "Your storage is full. Delete some chats first.",
  unsupported_type: "Only images (PNG, JPEG, GIF, WebP) and PDFs.",
  rate_limited: "Too many uploads. Wait a moment.",
  too_many_uploads: "Too many uploads at once. Wait a moment.",
};

export const ACCEPT_ATTRIBUTE = ACCEPTED_UPLOAD_TYPES;
export const MAX_FILES = MAX_ATTACHMENTS_PER_MESSAGE;

/** Why a file can't be attached, or null when it can. */
export function rejectReason(file: File): string | null {
  if (!ACCEPTED.has(file.type)) {
    return "Only images (PNG, JPEG, GIF, WebP) and PDFs.";
  }
  if (file.size === 0) {
    return SERVER_ERRORS.empty_file ?? "The file is empty.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "Larger than 20 MB.";
  }
  return null;
}

export class UploadError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "UploadError";
    this.retryable = retryable;
  }
}

function errorFor(status: number, body: string): UploadError {
  let code = "";
  try {
    code = String((JSON.parse(body) as { error?: unknown }).error ?? "");
  } catch {
    // Not JSON.
  }
  const message =
    SERVER_ERRORS[code] ??
    (status >= 500 ? "The upload failed. Try again." : "The upload failed.");
  return new UploadError(message, status >= 500 || status === 429);
}

/** Upload one file; `onProgress` gets 0–1. Abort with `signal`. */
export function uploadAttachment(
  file: File,
  {
    onProgress,
    signal,
  }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<UploadedAttachment> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/attachments");
    request.setRequestHeader("X-Filename", encodeURIComponent(file.name));
    request.responseType = "text";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(event.loaded / event.total);
      }
    };
    request.onload = () => {
      if (request.status === 201) {
        resolve(JSON.parse(request.responseText) as UploadedAttachment);
      } else {
        reject(errorFor(request.status, request.responseText));
      }
    };
    request.onerror = () =>
      reject(new UploadError("The connection was lost. Try again.", true));
    request.onabort = () =>
      reject(new DOMException("The upload was cancelled.", "AbortError"));
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}

/** Remove an upload that was never sent (best effort). */
export function deleteUpload(id: string) {
  fetch(`/api/attachments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  }).catch(() => undefined);
}

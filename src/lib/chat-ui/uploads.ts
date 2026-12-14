import {
  isAcceptedUpload,
  UPLOAD_TYPES_PHRASE,
} from "@/lib/attachments/file-types";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_PDF_PAGES,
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
  /** The type of what the user attached; the file part carries it as is. */
  mediaType: string;
  /** Bytes the model reads (the converted PDF, the extracted text). */
  size: number;
  width: number | null;
  height: number | null;
  filename: string;
  animated: boolean;
  /** Pages of a PDF, or of a Word or PowerPoint file once converted. */
  pages: number | null;
  /** A spreadsheet or text file too long to read: only its start is read. */
  truncated: boolean;
}

/** "Only images, PDFs, Word, PowerPoint, Excel, CSV and text files." */
const UNSUPPORTED = `Only ${UPLOAD_TYPES_PHRASE}.`;

const SERVER_ERRORS: Record<string, string> = {
  empty_file: "The file is empty.",
  invalid_file: "The file is damaged or not what its name says.",
  encrypted_pdf: "Password-protected PDFs can't be read.",
  encrypted_file: "Password-protected files can't be read.",
  invalid_body: "The upload was interrupted.",
  invalid_filename: "The file name isn't allowed.",
  length_required: "The upload was interrupted.",
  too_large: "Larger than 20 MB.",
  too_many_pages: `More than ${MAX_PDF_PAGES} pages.`,
  too_many_pixels: "The image is too large (too many pixels).",
  quota_exceeded: "Your storage is full. Delete some chats first.",
  unsupported_type: UNSUPPORTED,
  conversion_failed: "The file couldn't be opened. Try saving it as a PDF.",
  conversion_timeout: "The file took too long to open. Try saving it as a PDF.",
  converter_busy: "Too many files are being opened. Try again in a moment.",
  converter_unavailable:
    "Files can't be opened right now. Try again in a moment.",
  rate_limited: "Too many uploads. Wait a moment.",
  too_many_uploads: "Too many uploads at once. Wait a moment.",
};

/** Old Office formats, and what to save them as instead. */
const LEGACY_FORMATS: Record<string, string> = {
  doc: "docx",
  xls: "xlsx",
  ppt: "pptx",
};

export const MAX_FILES = MAX_ATTACHMENTS_PER_MESSAGE;

/** Why a file can't be attached, or null when it can. */
export function rejectReason(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  if (!isAcceptedUpload(file)) {
    const extension = file.name.includes(".")
      ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
      : "";
    const modern = LEGACY_FORMATS[extension];
    return modern
      ? `Old .${extension} files can't be read. Save it as .${modern} first.`
      : UNSUPPORTED;
  }
  if (file.size === 0) {
    return "The file is empty.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "Larger than 20 MB.";
  }
  return null;
}

/** The sentence for a failed upload's status and JSON body. */
export function uploadErrorMessage(status: number, body: string): string {
  let code = "";
  try {
    code = String((JSON.parse(body) as { error?: unknown }).error ?? "");
  } catch {
    // Not JSON.
  }
  return (
    SERVER_ERRORS[code] ??
    (status >= 500 ? "The upload failed. Try again." : "The upload failed.")
  );
}

export class UploadError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "UploadError";
    this.retryable = retryable;
  }
}

/**
 * Upload one file. `onProgress` gets 0–1 while the bytes go out, `onSent`
 * fires once they are all sent (the server may still be converting). Abort
 * with `signal`.
 */
export function uploadAttachment(
  file: File,
  {
    onProgress,
    onSent,
    signal,
  }: {
    onProgress?: (fraction: number) => void;
    onSent?: () => void;
    signal?: AbortSignal;
  } = {},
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
    request.upload.onload = () => onSent?.();
    request.onload = () => {
      if (request.status === 201) {
        resolve(JSON.parse(request.responseText) as UploadedAttachment);
      } else {
        reject(
          new UploadError(
            uploadErrorMessage(request.status, request.responseText),
            request.status >= 500 || request.status === 429,
          ),
        );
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

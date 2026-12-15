import type { useTranslations } from "next-intl";
import type { Messages } from "@/i18n/messages";
import { isAcceptedUpload } from "@/lib/attachments/file-types";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_PDF_PAGES,
  MAX_UPLOAD_BYTES,
} from "@/lib/attachments/limits";

/*
 * Attachment uploads from the composer: checked here first (type, size,
 * count) so a wrong file fails at once with a clear reason, then sent one
 * per request to `POST /api/attachments` with XHR (fetch has no upload
 * progress). Errors from the server map to one sentence each
 * (`chat.uploadErrors` in the messages, said with `uploadProblemText`).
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

type UploadErrorKey = keyof Messages["chat"]["uploadErrors"];

/** Why an upload failed: its sentence's key and the numbers in it. */
export type UploadProblem =
  | {
      key: Exclude<
        UploadErrorKey,
        "legacyFormat" | "tooManyFiles" | "tooLarge" | "tooManyPages"
      >;
    }
  | { key: "legacyFormat"; values: { extension: string; modern: string } }
  | { key: "tooManyFiles" | "tooManyPages"; values: { count: number } }
  | { key: "tooLarge"; values: { megabytes: number } };

/** "Larger than 20 MB." */
const TOO_LARGE: UploadProblem = {
  key: "tooLarge",
  values: { megabytes: MAX_UPLOAD_BYTES / (1024 * 1024) },
};

const SERVER_ERRORS: Record<string, UploadProblem> = {
  empty_file: { key: "empty" },
  invalid_file: { key: "invalidFile" },
  encrypted_pdf: { key: "encryptedPdf" },
  encrypted_file: { key: "encryptedFile" },
  invalid_body: { key: "interrupted" },
  invalid_filename: { key: "invalidFilename" },
  length_required: { key: "interrupted" },
  too_large: TOO_LARGE,
  too_many_pages: { key: "tooManyPages", values: { count: MAX_PDF_PAGES } },
  too_many_pixels: { key: "tooManyPixels" },
  quota_exceeded: { key: "quotaExceeded" },
  unsupported_type: { key: "unsupported" },
  conversion_failed: { key: "conversionFailed" },
  conversion_timeout: { key: "conversionTimeout" },
  converter_busy: { key: "converterBusy" },
  converter_unavailable: { key: "converterUnavailable" },
  rate_limited: { key: "rateLimited" },
  too_many_uploads: { key: "tooManyUploads" },
};

/** Old Office formats, and what to save them as instead. */
const LEGACY_FORMATS: Record<string, string> = {
  doc: "docx",
  xls: "xlsx",
  ppt: "pptx",
};

export const MAX_FILES = MAX_ATTACHMENTS_PER_MESSAGE;

/** "Up to 10 files per message." */
export const TOO_MANY_FILES: UploadProblem = {
  key: "tooManyFiles",
  values: { count: MAX_FILES },
};

/** Why a file can't be attached, or null when it can. */
export function rejectReason(file: {
  name: string;
  type: string;
  size: number;
}): UploadProblem | null {
  if (!isAcceptedUpload(file)) {
    const extension = file.name.includes(".")
      ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
      : "";
    const modern = LEGACY_FORMATS[extension];
    return modern
      ? { key: "legacyFormat", values: { extension, modern } }
      : { key: "unsupported" };
  }
  if (file.size === 0) {
    return { key: "empty" };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return TOO_LARGE;
  }
  return null;
}

/** The problem for a failed upload's status and JSON body. */
export function uploadErrorMessage(
  status: number,
  body: string,
): UploadProblem {
  let code = "";
  try {
    code = String((JSON.parse(body) as { error?: unknown }).error ?? "");
  } catch {
    // Not JSON.
  }
  return (
    SERVER_ERRORS[code] ??
    (status >= 500 ? { key: "failedTryAgain" } : { key: "failed" })
  );
}

/** A translator for `chat.uploadErrors`. */
type UploadErrorTranslator = ReturnType<
  typeof useTranslations<"chat.uploadErrors">
>;

/** The sentence for an upload problem, in the viewer's language. */
export function uploadProblemText(
  t: UploadErrorTranslator,
  problem: UploadProblem,
): string {
  switch (problem.key) {
    case "legacyFormat":
      return t(problem.key, problem.values);
    case "tooManyFiles":
    case "tooManyPages":
      return t(problem.key, problem.values);
    case "tooLarge":
      return t(problem.key, problem.values);
    default:
      return t(problem.key);
  }
}

export class UploadError extends Error {
  readonly problem: UploadProblem;
  readonly retryable: boolean;
  constructor(problem: UploadProblem, retryable: boolean) {
    super(problem.key);
    this.name = "UploadError";
    this.problem = problem;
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
      reject(new UploadError({ key: "connectionLost" }, true));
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

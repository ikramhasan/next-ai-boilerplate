import type { useTranslations } from "next-intl";
import type { Messages } from "@/i18n/messages";
import {
  isAcceptedUpload,
  isRecordingUpload,
} from "@/lib/attachments/file-types";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_PDF_PAGES,
  MAX_RECORDING_BYTES,
  MAX_RECORDING_SECONDS,
  MAX_UPLOAD_BYTES,
} from "@/lib/attachments/limits";
import type {
  OpenedRecording,
  RecordingState,
} from "@/lib/transcription/protocol";

/*
 * Attachment uploads from the composer: checked here first (type, size,
 * count) so a wrong file fails at once with a clear reason, then sent one
 * per request to `POST /api/attachments` with XHR (fetch has no upload
 * progress). Errors from the server map to one sentence each
 * (`chat.uploadErrors` in the messages, said with `uploadProblemText`).
 *
 * Audio and video go up in parts (`uploadRecording`) and are then
 * transcribed, which takes a while: the server is asked how it is going.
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
  /** A recording in which no speech was found. */
  silent?: boolean;
}

type UploadErrorKey = keyof Messages["chat"]["uploadErrors"];

/** Why an upload failed: its sentence's key and the numbers in it. */
export type UploadProblem =
  | {
      key: Exclude<
        UploadErrorKey,
        | "legacyFormat"
        | "tooManyFiles"
        | "tooLarge"
        | "tooManyPages"
        | "recordingTooLong"
      >;
    }
  | { key: "legacyFormat"; values: { extension: string; modern: string } }
  | { key: "tooManyFiles" | "tooManyPages"; values: { count: number } }
  | { key: "tooLarge"; values: { megabytes: number } }
  | { key: "recordingTooLong"; values: { hours: number } };

/** "Larger than 20 MB." */
const TOO_LARGE: UploadProblem = {
  key: "tooLarge",
  values: { megabytes: MAX_UPLOAD_BYTES / (1024 * 1024) },
};

const RECORDING_TOO_LARGE: UploadProblem = {
  key: "tooLarge",
  values: { megabytes: MAX_RECORDING_BYTES / (1024 * 1024) },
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
  recording_too_long: {
    key: "recordingTooLong",
    values: { hours: MAX_RECORDING_SECONDS / 3600 },
  },
  out_of_credits: { key: "outOfCredits" },
  too_many_transcriptions: { key: "tooManyTranscriptions" },
  not_enough_credits: { key: "notEnoughCredits" },
  transcription_paused: { key: "transcriptionUnavailable" },
  transcription_unavailable: { key: "transcriptionUnavailable" },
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

/**
 * Why a file can't be attached, or null when it can. `recordings`: the
 * server transcribes audio and video.
 */
export function rejectReason(
  file: {
    name: string;
    type: string;
    size: number;
  },
  { recordings = false }: { recordings?: boolean } = {},
): UploadProblem | null {
  if (!isAcceptedUpload(file, { recordings })) {
    const extension = file.name.includes(".")
      ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
      : "";
    const modern = LEGACY_FORMATS[extension];
    return modern
      ? { key: "legacyFormat", values: { extension, modern } }
      : { key: recordings ? "unsupportedWithRecordings" : "unsupported" };
  }
  if (file.size === 0) {
    return { key: "empty" };
  }
  if (recordings && isRecordingUpload(file)) {
    return file.size > MAX_RECORDING_BYTES ? RECORDING_TOO_LARGE : null;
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
    case "recordingTooLong":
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

/** The server does not have the recording any more. */
export class RecordingGoneError extends UploadError {
  constructor() {
    super({ key: "failedTryAgain" }, false);
    this.name = "RecordingGoneError";
  }
}

const RECORDINGS = "/api/attachments/recordings";
/** Waits before a part, or a question, is sent again. */
const RETRY_DELAYS_MS = [1000, 4000, 10_000] as const;

const isRetryable = (status: number) => status >= 500 || status === 429;

/** An upload's error, in words that fit a recording. */
function recordingError(status: number, body: string): UploadError {
  if (status === 404) {
    return new RecordingGoneError();
  }
  const problem = uploadErrorMessage(status, body);
  const fitting: Partial<Record<UploadProblem["key"], UploadProblem>> = {
    // It has a recording's name, so it is not what its name says.
    unsupported: { key: "invalidFile" },
    tooLarge: RECORDING_TOO_LARGE,
  };
  return new UploadError(fitting[problem.key] ?? problem, isRetryable(status));
}

async function recordingRequest<T>(
  path: string,
  init: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${RECORDINGS}${path}`, init);
  } catch (error) {
    if (init.signal?.aborted) {
      throw error;
    }
    throw new UploadError({ key: "connectionLost" }, true);
  }
  if (!response.ok) {
    throw recordingError(response.status, await response.text());
  }
  return (await response.json()) as T;
}

/** Send one part, with XHR for its progress in bytes. */
function sendPart(
  url: string,
  part: Blob,
  signal: AbortSignal | undefined,
  onProgress: (loaded: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open("PUT", url);
    request.responseType = "text";
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () => {
      if (request.status === 204) {
        resolve();
      } else {
        reject(recordingError(request.status, request.responseText));
      }
    };
    request.onerror = () =>
      reject(new UploadError({ key: "connectionLost" }, true));
    request.onabort = () =>
      reject(new DOMException("The upload was cancelled.", "AbortError"));
    request.onloadend = () => signal?.removeEventListener("abort", abort);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) {
      reject(new DOMException("The upload was cancelled.", "AbortError"));
      return;
    }
    // Untyped, or the browser sends the recording's own type along.
    request.send(part.slice(0, part.size, "application/octet-stream"));
  });
}

/** `send`, again after each delay while it fails for a passing reason. */
async function againOnFailure(send: () => Promise<void>): Promise<void> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof UploadError && error.retryable)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return send();
}

/**
 * Upload an audio or video file in parts; resolves with its id once the
 * server has all of it. A part that fails on the way is sent again, so a
 * short loss of connection does not cost the whole file. One that is given
 * up or cancelled is removed from the server. Then `transcribeRecording`.
 */
export async function uploadRecording(
  file: File,
  {
    onProgress,
    signal,
  }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  const { id, partBytes } = await recordingRequest<OpenedRecording>("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, size: file.size }),
  });
  // Not cancelled with `signal`: the server may have opened it, and only
  // its answer says what to remove. Nor does a page being left run the
  // `catch` below.
  const leaving = () => deleteUpload(id);
  window.addEventListener("pagehide", leaving);
  try {
    for (let start = 0, part = 1; start < file.size; start += partBytes) {
      const url = `${RECORDINGS}/${id}/parts/${part++}`;
      const bytes = file.slice(start, Math.min(start + partBytes, file.size));
      await againOnFailure(() =>
        sendPart(url, bytes, signal, (loaded) =>
          onProgress?.(Math.min((start + loaded) / file.size, 1)),
        ),
      );
    }
    return id;
  } catch (error) {
    deleteUpload(id);
    throw error;
  } finally {
    window.removeEventListener("pagehide", leaving);
  }
}

/** Start transcribing an uploaded recording, or try again after a failure. */
export function transcribeRecording(id: string): Promise<RecordingState> {
  return recordingRequest(`/${encodeURIComponent(id)}`, { method: "POST" });
}

/**
 * How a recording is doing; `gone` when the server has no such unsent
 * recording (sent from another tab, removed, or left for a day).
 */
export async function readRecording(
  id: string,
): Promise<RecordingState | { state: "gone" }> {
  const response = await fetch(`${RECORDINGS}/${encodeURIComponent(id)}`);
  if (response.status === 404) {
    return { state: "gone" };
  }
  if (!response.ok) {
    throw new Error(`The recording's state: ${response.status}`);
  }
  return (await response.json()) as RecordingState;
}

/** Why a transcription failed, for its card. */
export function transcriptionProblem(
  error: Extract<RecordingState, { state: "failed" }>["error"],
): UploadProblem {
  return error === "unreadable"
    ? { key: "recordingUnreadable" }
    : { key: "transcriptionFailed" };
}

/** Remove an upload that was never sent (best effort, the page may go). */
export function deleteUpload(id: string) {
  fetch(`/api/attachments/${encodeURIComponent(id)}`, {
    method: "DELETE",
    keepalive: true,
  }).catch(() => undefined);
}

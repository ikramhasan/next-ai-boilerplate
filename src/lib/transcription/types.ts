import type { TranscriptToken } from "./transcript";

/*
 * The one seam to the transcription provider. A job is a file uploaded to
 * it and a transcription of that file; both stay there until deleted, and
 * both carry our reference (the `transcription` row's id, nothing about the
 * user or the app), so what a dead process left behind can be found again.
 */

export interface ProviderJob {
  status: "running" | "completed" | "failed";
  /** The audio's length, once the provider knows it. */
  durationMs: number | null;
  /** Failed because of the file itself: sending it again cannot help. */
  unreadable: boolean;
}

export interface TranscriptionProvider {
  /** Upload the file; returns its id there. */
  upload(input: {
    body: ReadableStream<Uint8Array>;
    size: number;
    /** For the name it gets there (`recording.<extension>`). */
    extension: string;
    reference: string;
    signal: AbortSignal;
  }): Promise<string>;
  /** Start transcribing an uploaded file; returns the job's id. */
  start(fileId: string, reference: string): Promise<string>;
  /** The job as it is now; null when there is none by that id. */
  job(jobId: string): Promise<ProviderJob | null>;
  transcript(jobId: string): Promise<TranscriptToken[]>;
  /** False while the provider still works on it. Gone already is fine. */
  deleteJob(jobId: string): Promise<boolean>;
  deleteFile(fileId: string): Promise<void>;
  /** Everything there that carries the reference. */
  find(reference: string): Promise<{ fileIds: string[]; jobIds: string[] }>;
}

/**
 * The provider refused, or could not be reached. The message holds our own
 * words only; what the provider said goes to the console (`localOnly`).
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    /**
     * `retry`: may work in a moment. `refused`: will not until an operator
     * does something (key, balance). `unreadable`: it is the file.
     */
    readonly reason: "retry" | "refused" | "unreadable",
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

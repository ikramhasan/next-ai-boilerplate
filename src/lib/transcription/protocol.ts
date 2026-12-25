import type { UploadedAttachment } from "@/lib/chat-ui/uploads";

/*
 * What the recording routes answer (`/api/attachments/recordings`), shared
 * with the browser. Client-safe.
 */

/** `POST /api/attachments/recordings`: where to send the parts. */
export interface OpenedRecording {
  id: string;
  /** Bytes per part; the last may be shorter. */
  partBytes: number;
}

export type RecordingState =
  | { state: "transcribing" }
  /**
   * `unreadable`: it is the file, trying again cannot help. `not_started`:
   * uploaded, but refused when it should have started (no credits, say).
   */
  | {
      state: "failed";
      error: "unreadable" | "unavailable" | "timeout" | "not_started";
    }
  | { state: "ready"; attachment: UploadedAttachment };

/** `{ error }` of a refusal the recording routes add to the upload's own. */
export type RecordingRefusal =
  | "transcription_unavailable"
  | "transcription_paused"
  | "out_of_credits"
  | "not_enough_credits"
  | "recording_too_long"
  | "too_many_transcriptions";

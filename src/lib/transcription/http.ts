import "server-only";
import { BodyError, json } from "@/lib/attachments/http";
import { QuotaExceededError } from "@/lib/attachments/store";
import { type RecordingError, RecordingRefused } from "./recordings";

const STATUS: Record<RecordingError, number> = {
  not_found: 404,
  incomplete: 409,
  invalid_body: 400,
  unsupported_type: 415,
  recording_too_long: 413,
  out_of_credits: 402,
  not_enough_credits: 402,
  too_many_transcriptions: 429,
  transcription_paused: 503,
  transcription_unavailable: 503,
};

/** `work`'s response, or a refusal as `{ error }` with its status. */
export async function answerRecording(
  work: () => Promise<Response>,
): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RecordingRefused) {
      return json(STATUS[error.code], { error: error.code });
    }
    if (error instanceof QuotaExceededError) {
      return json(413, { error: "quota_exceeded" });
    }
    if (error instanceof BodyError) {
      return error.code === "too_large"
        ? json(413, { error: "too_large" })
        : json(400, { error: "invalid_body" });
    }
    throw error;
  }
}

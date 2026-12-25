import { json } from "@/lib/attachments/http";
import { TRANSCRIBE_RATE_LIMIT } from "@/lib/attachments/limits";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";
import { answerRecording } from "@/lib/transcription/http";
import { recordingState, startRecording } from "@/lib/transcription/recordings";

/*
 * One of the user's recordings that no message carries yet: `POST` (no
 * body) says its parts are all sent, or asks to try a failed transcription
 * again; `GET` says how it is going (`RecordingState`). It is removed like
 * any attachment, with `DELETE /api/attachments/<id>`.
 */

type Context = RouteContext<"/api/attachments/recordings/[id]">;

export const POST = withUser<Context>(async (_request, { params, user }) => {
  const { id } = await params;
  const limit = await consumeRateLimit(
    `attachments:transcribe:${user.id}`,
    TRANSCRIBE_RATE_LIMIT,
  );
  if (!limit.allowed) {
    return json(
      429,
      { error: "rate_limited" },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  return answerRecording(async () => json(200, await startRecording(user, id)));
});

export const GET = withUser<Context>(async (_request, { params, user }) => {
  const { id } = await params;
  return answerRecording(async () =>
    json(200, await recordingState(user.id, id)),
  );
});

import {
  acquireUploadSlot,
  declaredLength,
  json,
  readBody,
} from "@/lib/attachments/http";
import { MAX_CONCURRENT_UPLOADS } from "@/lib/attachments/limits";
import { withUser } from "@/lib/auth/route";
import { answerRecording } from "@/lib/transcription/http";
import {
  RecordingRefused,
  storeRecordingPart,
} from "@/lib/transcription/recordings";

/*
 * One part of a recording's upload: its raw bytes as the body, numbered
 * from 1, each of `partBytes` but the last. Sending a part again replaces
 * it, so a lost request is simply repeated.
 */

type Context = RouteContext<"/api/attachments/recordings/[id]/parts/[part]">;

export const PUT = withUser<Context>(async (request, { params, user }) => {
  const { id, part } = await params;
  const release = acquireUploadSlot(user.id, MAX_CONCURRENT_UPLOADS);
  if (!release) {
    return json(429, { error: "too_many_uploads" }, { "Retry-After": "5" });
  }
  try {
    return await answerRecording(async () => {
      const partNumber = /^\d{1,4}$/.test(part) ? Number(part) : 0;
      await storeRecordingPart(user, id, partNumber, async (length) => {
        if (declaredLength(request) !== length) {
          throw new RecordingRefused("invalid_body");
        }
        return readBody(request, length);
      });
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    });
  } finally {
    release();
  }
});

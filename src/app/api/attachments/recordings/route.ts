import { z } from "zod";
import { BodyTooLargeError, readJsonBody } from "@/lib/ai/chat/http";
import { trackFeature } from "@/lib/analytics/server";
import { json } from "@/lib/attachments/http";
import {
  MAX_RECORDING_BYTES,
  RECORDING_PART_BYTES,
  UPLOAD_RATE_LIMIT,
} from "@/lib/attachments/limits";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";
import { answerRecording } from "@/lib/transcription/http";
import type { OpenedRecording } from "@/lib/transcription/protocol";
import { openRecording } from "@/lib/transcription/recordings";

/*
 * Attach an audio or video file, step 1 of 3: `{ filename, size }` opens
 * the upload. The parts go to `[id]/parts/[part]`, then `POST [id]` starts
 * the transcription. In parts, because a recording can be larger than what
 * a proxy in front lets through in one request (Cloudflare: 100 MB) and
 * than what this server should hold in memory.
 */

const MAX_BODY_BYTES = 8 * 1024;

const bodySchema = z.object({
  filename: z.string().max(1000),
  size: z.number().int().nonnegative(),
});

export const POST = withUser(async (request, { user }) => {
  const limit = await consumeRateLimit(
    `attachments:upload:${user.id}`,
    UPLOAD_RATE_LIMIT,
  );
  if (!limit.allowed) {
    return json(
      429,
      { error: "rate_limited" },
      { "Retry-After": String(limit.retryAfter) },
    );
  }
  let raw: unknown;
  try {
    raw = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError || error instanceof SyntaxError) {
      return json(400, { error: "invalid_body" });
    }
    throw error;
  }
  const body = bodySchema.safeParse(raw);
  if (!body.success) {
    return json(400, { error: "invalid_body" });
  }
  if (body.data.size === 0) {
    return json(400, { error: "empty_file" });
  }
  if (body.data.size > MAX_RECORDING_BYTES) {
    return json(413, { error: "too_large" });
  }
  return answerRecording(async () => {
    const id = await openRecording(user, body.data);
    trackFeature(user.id, "attachment");
    return json(201, {
      id,
      partBytes: RECORDING_PART_BYTES,
    } satisfies OpenedRecording);
  });
});

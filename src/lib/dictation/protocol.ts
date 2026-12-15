import { z } from "zod";

/*
 * What the browser and the dictation routes say to each other (client-safe).
 *
 *   POST /api/dictation/sessions            201 DictationSession | error
 *   POST /api/dictation/sessions/<id>/end   204 (idempotent)
 *
 * The audio never passes through the app: the browser streams it to the
 * provider with the session's short-lived key, and the transcript goes
 * straight into the message field. The server only opens, meters and
 * closes the session.
 */

export const DICTATION_SESSIONS_PATH = "/api/dictation/sessions";

export const dictationSessionEndPath = (id: string) =>
  `${DICTATION_SESSIONS_PATH}/${encodeURIComponent(id)}/end`;

const sessionBase = {
  id: z.string().min(1),
  /** The provider drops the stream after this long; stop a little before. */
  maxSeconds: z.number().int().positive(),
};

export const dictationSessionSchema = z.discriminatedUnion("mode", [
  z.object({
    ...sessionBase,
    mode: z.literal("soniox"),
    /** `wss://…/transcribe-websocket` in the deployment's region. */
    url: z.string().startsWith("wss://"),
    /** Single-use temporary key (`snx_temp_…`), valid for about a minute. */
    apiKey: z.string().min(1),
    model: z.string().min(1),
  }),
  // `AI_MOCK=true`: a scripted transcript, no provider and no network.
  z.object({ ...sessionBase, mode: z.literal("mock") }),
]);

export type DictationSession = z.infer<typeof dictationSessionSchema>;

const DICTATION_ERROR_CODES = [
  /** 402: a non-admin with no credits left. */
  "out-of-credits",
  /** 429: too many sessions started; `retryAfter` seconds. */
  "rate-limit",
  /** 429: the user's or the app's daily spend cap is reached. */
  "spend-limit",
  /** 503: an admin paused chat. */
  "paused",
  /** 503: no provider configured, or the provider refused a key. */
  "unavailable",
] as const;

/**
 * The sentence the client shows for a refusal, in the viewer's language:
 * `chat.dictation.reasons.<reason>`. The server never sends the words.
 */
const DICTATION_REFUSAL_REASONS = [
  "outOfCredits",
  "rateLimited",
  "userSpendLimit",
  "globalSpendLimit",
  "paused",
  "unavailable",
] as const;

export type DictationRefusalReason = (typeof DICTATION_REFUSAL_REASONS)[number];

export const dictationErrorSchema = z.object({
  error: z.enum(DICTATION_ERROR_CODES),
  // A reason this client does not know falls back to the code's own.
  reason: z.enum(DICTATION_REFUSAL_REASONS).optional().catch(undefined),
  retryAfter: z.number().optional(),
});

export type DictationError = z.infer<typeof dictationErrorSchema>;

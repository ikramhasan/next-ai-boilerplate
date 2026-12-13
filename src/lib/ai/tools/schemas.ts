import { z } from "zod";

/*
 * Input and output schemas of the chat's tools. Client-safe (no server code)
 * so the UI's message type (`ChatUIMessage` in `@/lib/ai/chat/types`) is
 * derived from the same schemas the tools validate with.
 *
 * To add a tool: add its schemas here, its entry to `ChatToolSchemas`, its
 * step in its own file next to `current-time.ts`, and register it in
 * `registry.ts`. Keep descriptions and schemas stable: the tool list is part
 * of the cached prompt prefix.
 */

export const currentTimeInput = z.object({
  timeZone: z
    .string()
    .min(1)
    .max(64)
    .describe('An IANA time zone such as "Europe/Berlin" or "UTC".'),
});

export const currentTimeOutput = z.object({
  timeZone: z.string(),
  /** ISO 8601 instant (UTC). */
  iso: z.string(),
  /** Wall-clock date and time in the zone, e.g. "Monday, 14 December 2026, 09:30". */
  local: z.string(),
  /** UTC offset of the zone at that instant, e.g. "GMT+01:00". */
  utcOffset: z.string(),
});

export const sendNoteInput = z.object({
  subject: z.string().min(1).max(120).describe("Short subject line."),
  body: z.string().min(1).max(2000).describe("The note, plain text."),
});

export const sendNoteOutput = z.object({
  sent: z.literal(true),
  /** The signed-in user's own address (the only recipient this tool has). */
  to: z.string(),
  sentAt: z.string(),
});

export type CurrentTimeInput = z.infer<typeof currentTimeInput>;
export type CurrentTimeOutput = z.infer<typeof currentTimeOutput>;
export type SendNoteInput = z.infer<typeof sendNoteInput>;
export type SendNoteOutput = z.infer<typeof sendNoteOutput>;

/** Tool names as the model and the UI see them (`tool-<name>` parts). */
const TOOL_NAMES = ["getCurrentTime", "sendNoteToSelf"] as const;
export type ChatToolName = (typeof TOOL_NAMES)[number];

/** Tools that run only after the user approves the call. */
export const APPROVAL_TOOLS: ReadonlySet<string> = new Set<ChatToolName>([
  "sendNoteToSelf",
]);

/** For the UI message type: each tool's input and output. */
export type ChatToolSchemas = {
  getCurrentTime: { input: CurrentTimeInput; output: CurrentTimeOutput };
  sendNoteToSelf: { input: SendNoteInput; output: SendNoteOutput };
};

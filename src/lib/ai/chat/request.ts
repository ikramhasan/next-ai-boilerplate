import { z } from "zod";
import type { ChatRefusalReason } from "@/lib/ai/chat/types";
import { MAX_MESSAGE_CHARS, MAX_MESSAGE_PARTS } from "@/lib/ai/limits";
import { isAttachableMediaType } from "@/lib/attachments/file-types";
import { MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/attachments/limits";
import { attachmentIdFromUrl } from "@/lib/attachments/url";
import { storableText } from "@/lib/storable-text";

/*
 * The body of `POST /api/chat`. Client-safe: the UI can build it with these
 * types. Everything in it is untrusted; the server re-reads all history
 * from the database and takes only the new user message (or the approval
 * answers) from here.
 */

/** UUIDs are compared lowercase everywhere (Postgres prints them so). */
/**
 * A refusal the schema makes, by the name of its sentence: `start-turn.ts`
 * sends it as the response's `reason`, and the client says it in the
 * viewer's language (`chat.refusals.<reason>`).
 */
const reason = (name: ChatRefusalReason) => name;

const uuid = z.uuid().transform((value) => value.toLowerCase());

const textPart = z.object({
  type: z.literal("text"),
  text: z.string().max(MAX_MESSAGE_CHARS).transform(storableText),
});

const filePart = z.object({
  type: z.literal("file"),
  // The upload's type. Only a hint for display: the server reads the stored
  // row's type, never this one.
  mediaType: z
    .string()
    .max(200)
    .refine(isAttachableMediaType, {
      message: reason("unsupportedAttachment"),
    }),
  filename: z.string().max(255).transform(storableText).optional(),
  url: z.string().refine((url) => attachmentIdFromUrl(url) !== null, {
    message: reason("attachmentNotUploaded"),
  }),
});

/**
 * `data-*` parts are written by the server (the memory snapshot,
 * `src/lib/memory/snapshot.ts`), never taken from a client: dropped before
 * the parts are read, so a message sent again with its stored parts works
 * and a client cannot plant its own snapshot.
 */
function withoutDataParts(parts: unknown): unknown {
  return Array.isArray(parts)
    ? parts.filter((part) => {
        const type = (part as { type?: unknown } | null)?.type;
        return !(typeof type === "string" && type.startsWith("data-"));
      })
    : parts;
}

export const userMessageSchema = z
  .object({
    id: uuid,
    role: z.literal("user"),
    parts: z.preprocess(
      withoutDataParts,
      z
        .array(z.discriminatedUnion("type", [textPart, filePart]))
        .min(1)
        .max(MAX_MESSAGE_PARTS),
    ),
  })
  .superRefine((message, ctx) => {
    let chars = 0;
    let files = 0;
    for (const part of message.parts) {
      if (part.type === "text") {
        chars += part.text.length;
      } else {
        files++;
      }
    }
    if (chars > MAX_MESSAGE_CHARS) {
      ctx.addIssue({ code: "custom", message: reason("messageTooLong") });
    }
    if (files > MAX_ATTACHMENTS_PER_MESSAGE) {
      ctx.addIssue({ code: "custom", message: reason("tooManyAttachments") });
    }
    if (chars === 0 && files === 0) {
      ctx.addIssue({ code: "custom", message: reason("messageEmpty") });
    }
  });

/** The one thing read from an approval message: the user's answers. */
const approvalAnswer = z.object({
  toolCallId: z.string().min(1).max(200),
  state: z.literal("approval-responded"),
  approval: z.object({
    id: z.string().min(1).max(200),
    approved: z.boolean(),
    reason: z.string().max(1000).transform(storableText).optional(),
  }),
});

/**
 * What `useChat` sends after `addToolApprovalResponse`: the assistant
 * message with its approval parts answered. Only the answers are used.
 */
export const approvalMessageSchema = z.object({
  id: uuid,
  role: z.literal("assistant"),
  parts: z.array(z.unknown()).max(500),
});

export const chatRequestSchema = z.object({
  /** The chat. A new chat may use a browser-generated UUID. */
  id: uuid,
  trigger: z.enum(["submit-message", "regenerate-message"]),
  /** For `regenerate-message`: the message to answer again. */
  messageId: uuid.optional(),
  /**
   * For `submit-message`: the new user message (`userMessageSchema`), or
   * the assistant message carrying approval answers
   * (`approvalMessageSchema`). Parsed by role in the route, for clear errors.
   */
  message: z.looseObject({ role: z.enum(["user", "assistant"]) }).optional(),
  /**
   * For `submit-message` with a user message: the stored user message it
   * replaces. The new message becomes that message's sibling (a new
   * branch); the old one and its answers stay.
   */
  editOf: uuid.optional(),
  /** Defaults to the chat's last model (or the app default). */
  model: z.string().max(100).optional(),
  effort: z.string().max(20).optional(),
  /**
   * The browser's IANA time zone, for tools that need the user's local
   * time. Not authority: checked on the server, and unknown or invalid
   * zones are dropped.
   */
  timeZone: z.string().max(64).optional(),
});

export type ChatRequestBody = z.input<typeof chatRequestSchema>;
export type ChatRequest = z.output<typeof chatRequestSchema>;
export type UserMessageInput = z.output<typeof userMessageSchema>;

export interface ApprovalAnswer {
  toolCallId: string;
  approvalId: string;
  approved: boolean;
  reason?: string;
}

/** The answered approvals in an approval message's parts. */
export function readApprovalAnswers(
  parts: readonly unknown[],
): ApprovalAnswer[] {
  const answers: ApprovalAnswer[] = [];
  for (const part of parts) {
    const parsed = approvalAnswer.safeParse(part);
    if (parsed.success) {
      const answer: ApprovalAnswer = {
        toolCallId: parsed.data.toolCallId,
        approvalId: parsed.data.approval.id,
        approved: parsed.data.approval.approved,
      };
      if (parsed.data.approval.reason !== undefined) {
        answer.reason = parsed.data.approval.reason;
      }
      answers.push(answer);
    }
  }
  return answers;
}

/** The attachment ids a user message references. */
export function attachmentIdsOf(message: UserMessageInput): string[] {
  const ids: string[] = [];
  for (const part of message.parts) {
    if (part.type === "file") {
      const id = attachmentIdFromUrl(part.url);
      if (id) {
        ids.push(id);
      }
    }
  }
  return ids;
}

/**
 * The attachment ids every file part of a conversation references, once per
 * reference: a file sent again in a later message is sent to the model
 * twice. Reads stored messages, so it takes parts of any shape.
 */
export function attachmentIdsInHistory(
  messages: readonly { parts: readonly unknown[] }[],
): string[] {
  const ids: string[] = [];
  for (const { parts } of messages) {
    for (const part of parts) {
      const loose = part as { type?: unknown; url?: unknown } | null;
      const id =
        loose?.type === "file" && typeof loose.url === "string"
          ? attachmentIdFromUrl(loose.url)
          : null;
      if (id) {
        ids.push(id);
      }
    }
  }
  return ids;
}

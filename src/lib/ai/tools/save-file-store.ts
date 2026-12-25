import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/db/client";
import { run, toolCall, toolEffect } from "@/db/schema/chat";
import { branchedToolOutputs } from "@/lib/ai/chat/branched-tools";
import { sanitizeFilename } from "@/lib/attachments/filename";
import { acquireUploadSlot } from "@/lib/attachments/http";
import {
  MAX_CONCURRENT_UPLOADS,
  MAX_UPLOAD_BYTES,
} from "@/lib/attachments/limits";
import {
  AttachmentError,
  type AttachmentRejection,
  processAttachment,
} from "@/lib/attachments/process";
import { createAttachment, QuotaExceededError } from "@/lib/attachments/store";
import { attachmentUrl } from "@/lib/attachments/url";
import { getBackend } from "@/lib/connections/backend";
import { isSandboxFileUrl } from "@/lib/connections/sandbox-files";
import { connectionStepError } from "./connection-calls";
import type { ToolContext } from "./run-tool";
import {
  MAX_SAVED_FILES_PER_RUN,
  type SaveFileInput,
  type SaveFileOutput,
  saveFileOutput,
} from "./schemas";

/*
 * The server side of `saveFile`: fetch a file the sandbox uploaded, check it
 * like any upload (`processAttachment`: the type comes from the bytes) and
 * store it as an attachment of the answer, under the run's owner.
 *
 * - Only a link this chat's own sandbox printed is fetched: a page or an
 *   app's output cannot make the server fetch an address, nor put a
 *   stranger's file into the chat.
 * - A re-run finds the recorded result (`tool_effect`). One that died in
 *   between stores the file again: a spare copy, deleted with the chat.
 */

const SANDBOX_TOOLS = [
  "COMPOSIO_REMOTE_WORKBENCH",
  "COMPOSIO_REMOTE_BASH_TOOL",
];

const TYPES =
  "images (PNG, JPEG, GIF, WebP), PDF, Word, PowerPoint, Excel, CSV, TSV, Markdown, JSON, HTML, XML, YAML, text and code";

/** What the model reads; refusals without an entry get the last sentence. */
const REFUSALS: Partial<Record<AttachmentRejection, string>> = {
  empty_file: "The file is empty.",
  too_large: "The file is too large.",
  too_many_pixels: "The image has too many pixels. Save it smaller.",
  too_many_pages: "The document has too many pages.",
  unsupported_type: `This file type cannot be saved. Supported: ${TYPES}.`,
};
const REFUSED = "The file could not be read as the type it claims to be.";

/** Failures of the converter that may pass on another try. */
const TEMPORARY: ReadonlySet<AttachmentRejection> = new Set([
  "conversion_timeout",
  "converter_busy",
  "converter_unavailable",
]);

/** `[`, `]` and `\\` would end the Markdown label early. */
export function savedFileOutput(file: {
  id: string;
  filename: string;
  image: boolean;
}): SaveFileOutput {
  const url = attachmentUrl(file.id);
  const name = file.image
    ? file.filename.replace(/\.[a-z0-9]+$/i, "")
    : file.filename;
  const label = name.replace(/[[\]\\\s]+/g, " ").trim();
  return {
    url,
    name: file.filename,
    kind: file.image ? "image" : "file",
    markdown: file.image ? `![${label}](${url})` : `[${label}](${url})`,
    instructions: file.image
      ? "The user does not see the image yet. Put this markdown in your answer, on a line of its own, where the image belongs. You may reword the text in the brackets to describe the image; copy the address exactly."
      : "The user does not see the file yet. Put this markdown in your answer, on a line of its own, exactly as it is: it shows as a download.",
  };
}

export async function saveSandboxFile(
  input: SaveFileInput,
  context: ToolContext,
): Promise<SaveFileOutput> {
  const key = `saveFile:${context.toolCallId}`;
  const [done] = await db
    .select({ result: toolEffect.result })
    .from(toolEffect)
    .where(and(eq(toolEffect.key, key), eq(toolEffect.userId, context.userId)));
  if (done) {
    return saveFileOutput.parse(done.result);
  }
  await assertOwnLink(input.url, context);
  await assertBudget(context);

  const output = await withSaveSlot(context.userId, () =>
    fetchAndStore(input, context),
  );
  await db
    .insert(toolEffect)
    .values({
      key,
      userId: context.userId,
      toolName: "saveFile",
      status: "done",
      result: output,
    })
    .onConflictDoNothing({ target: toolEffect.key });
  return output;
}

/** A user's slots for files in memory, shared with their uploads. */
const SLOT_POLL_MS = 250;
const SLOT_WAIT_MS = 60_000;

/** Wait for one of the user's upload slots: calls of one step run at once. */
export async function withSaveSlot<T>(
  userId: string,
  work: () => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + SLOT_WAIT_MS;
  let release = acquireUploadSlot(userId, MAX_CONCURRENT_UPLOADS);
  while (!release) {
    if (Date.now() > deadline) {
      throw new Error("Other files are still being saved.");
    }
    await new Promise((resolve) => setTimeout(resolve, SLOT_POLL_MS));
    release = acquireUploadSlot(userId, MAX_CONCURRENT_UPLOADS);
  }
  try {
    return await work();
  } finally {
    release();
  }
}

async function fetchAndStore(
  input: SaveFileInput,
  context: ToolContext,
): Promise<SaveFileOutput> {
  let bytes: Uint8Array | null;
  try {
    bytes = await getBackend().downloadSandboxFile(input.url, MAX_UPLOAD_BYTES);
  } catch (error) {
    throw connectionStepError(error, { retryUpstream: true });
  }
  if (!bytes) {
    throw new FatalError(
      "The file is too large (20 MB at most) or its link has expired. Upload it again with upload_local_file.",
    );
  }

  try {
    const file = await processAttachment(bytes, input.name);
    const saved = await createAttachment({
      userId: context.userId,
      file,
      filename: sanitizeFilename(input.name, file.extension),
      link: { chatId: context.chatId, messageId: context.messageId },
    });
    return savedFileOutput({ ...saved, image: file.kind === "image" });
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      throw new FatalError(
        "The user's file storage is full. Tell them; the file was not saved.",
      );
    }
    if (error instanceof AttachmentError && !TEMPORARY.has(error.code)) {
      throw new FatalError(REFUSALS[error.code] ?? REFUSED);
    }
    throw error;
  }
}

/** Whether the sandbox printed the link before this chat was branched off. */
async function printedBeforeBranch(url: string, context: ToolContext) {
  return (
    isSandboxFileUrl(url) &&
    (await branchedToolOutputs(context, SANDBOX_TOOLS)).some((output) =>
      JSON.stringify(output).includes(url),
    )
  );
}

async function assertOwnLink(url: string, context: ToolContext) {
  const [printed] = isSandboxFileUrl(url)
    ? await db
        .select({ id: toolCall.id })
        .from(toolCall)
        .innerJoin(run, eq(run.id, toolCall.runId))
        .where(
          and(
            eq(run.chatId, context.chatId),
            eq(toolCall.userId, context.userId),
            inArray(toolCall.toolName, SANDBOX_TOOLS),
            eq(toolCall.status, "succeeded"),
            sql`position(${url} in ${toolCall.output}::text) > 0`,
          ),
        )
        .limit(1)
    : [];
  if (!(printed || (await printedBeforeBranch(url, context)))) {
    throw new FatalError(
      "Only a file the sandbox uploaded in this chat can be saved. Call upload_local_file in COMPOSIO_REMOTE_WORKBENCH, print its s3_url, and pass exactly that address.",
    );
  }
}

/**
 * Only the calls created before this one count (like `assertWebBudget`): of
 * many made at once, the first ones run and the rest are refused.
 */
async function assertBudget(context: ToolContext) {
  const earlier = await db
    .select({ id: toolCall.id })
    .from(toolCall)
    .where(
      and(
        eq(toolCall.runId, context.runId),
        eq(toolCall.toolName, "saveFile"),
        ne(toolCall.status, "failed"),
        ne(toolCall.toolCallId, context.toolCallId),
        sql`(${toolCall.createdAt}, ${toolCall.id}) < (
          select created_at, id from tool_call
          where run_id = ${context.runId}
            and tool_call_id = ${context.toolCallId}
        )`,
      ),
    )
    .limit(MAX_SAVED_FILES_PER_RUN);
  if (earlier.length >= MAX_SAVED_FILES_PER_RUN) {
    throw new FatalError(
      `This answer has saved ${MAX_SAVED_FILES_PER_RUN} files, the most it may. Answer with those.`,
    );
  }
}

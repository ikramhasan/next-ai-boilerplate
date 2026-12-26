import { ATTACHMENT_REF_PROTOCOL, attachmentIdFromRef } from "./attachment-ref";
import type { ModelCallOptions } from "./model-types";
import { notePdfPages } from "./usage-iterations";

type Prompt = ModelCallOptions["prompt"];

function hasReference(prompt: Prompt): boolean {
  return prompt.some(
    (message) =>
      message.role === "user" &&
      message.content.some(
        (part) =>
          part.type === "file" &&
          part.data.type === "url" &&
          part.data.url.protocol === ATTACHMENT_REF_PROTOCOL,
      ),
  );
}

type UserMessage = Extract<Prompt[number], { role: "user" }>;
type UserPart = UserMessage["content"][number];
type Loader = typeof import("@/lib/attachments/model").loadAttachmentForModel;

async function resolvePart(
  part: UserPart,
  userId: string,
  load: Loader,
): Promise<UserPart> {
  const attachmentId =
    part.type === "file" && part.data.type === "url"
      ? attachmentIdFromRef(part.data.url.href)
      : null;
  if (part.type !== "file" || !attachmentId) {
    return part;
  }
  const file = await load({ attachmentId, userId });
  if (!file) {
    const error = new Error(
      `Attachment ${attachmentId} is missing or not owned by the user.`,
    );
    error.name = "AttachmentUnavailableError";
    throw error;
  }
  if (file.pageCount !== null) {
    notePdfPages(file.data, file.pageCount);
  }
  return {
    ...part,
    mediaType: file.mediaType,
    filename: part.filename ?? file.filename,
    data: { type: "data", data: file.data },
  };
}

/**
 * Replace attachment references (`app-attachment://<id>`) in user messages
 * with the stored bytes. Called by the chat model inside its model step,
 * right before the provider call, where it runs inline: the `"use step"`
 * directive only keeps the storage code out of the workflow bundle. The
 * bytes are verified against their stored hash, so every call sends the
 * same bytes and the cached prompt prefix holds.
 */
export async function resolveAttachments(
  prompt: Prompt,
  userId: string,
): Promise<Prompt> {
  "use step";
  if (!hasReference(prompt)) {
    return prompt;
  }
  const { loadAttachmentForModel } = await import("@/lib/attachments/model");
  const resolved: Prompt = [];
  for (const message of prompt) {
    if (message.role !== "user") {
      resolved.push(message);
      continue;
    }
    const content: UserPart[] = [];
    for (const part of message.content) {
      content.push(await resolvePart(part, userId, loadAttachmentForModel));
    }
    resolved.push({ ...message, content });
  }
  return resolved;
}

import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { sharedMetadata } from "@/lib/ai/chat/usage-visibility";
import {
  attachmentIdFromUrl,
  replaceAttachmentUrls,
  sharedAttachmentUrl,
} from "@/lib/attachments/url";
import { projectToolPart } from "./tool-projection";
import type { SharedChatMessage, SharedChatMessagePart } from "./types";

/*
 * The shared-view sanitiser: a stored message as a viewer of a shared chat
 * receives it. Pure. This is the privacy boundary of sharing, so it is an
 * allow-list at every level:
 *
 * - metadata through `sharedMetadata` (no usage, run, model or effort);
 * - parts by type: `text` and `reasoning` (their text), `step-start`,
 *   `file`, and the app's own tool parts through their projection
 *   (`tool-projection.ts`). Anything else (sources, data parts, dynamic
 *   tools, part types added later) is dropped;
 * - fields by name within each part, so `providerMetadata` (signatures,
 *   provider ids) and anything added later never pass.
 *
 * Files: an image that is one of our attachments gets the share-scoped URL
 * (`/api/share/<shareId>/attachments/<id>`, served only to people the share
 * is open to, and only for images on the snapshot's path). Every other file
 * keeps its name and type but not its URL (`url: ""`; one linked in an
 * answer's text gets a share address that serves images only): viewers never
 * download documents, and the owner's `/api/attachments/<id>` never leaves.
 */

const TEXT_STATES = new Set(["streaming", "done"]);

type LoosePart = { type: string; [key: string]: unknown };

function textOf(
  part: LoosePart,
  shareId: string,
): { text: string; state?: "streaming" | "done" } | null {
  if (typeof part.text !== "string") {
    return null;
  }
  return {
    // Files the answer shows in its text (`saveFile`): the share's address.
    text: replaceAttachmentUrls(part.text, (id) =>
      sharedAttachmentUrl(shareId, id),
    ),
    ...(typeof part.state === "string" && TEXT_STATES.has(part.state)
      ? { state: part.state as "streaming" | "done" }
      : {}),
  };
}

function filePart(
  part: LoosePart,
  shareId: string,
): SharedChatMessagePart | null {
  if (typeof part.mediaType !== "string" || typeof part.url !== "string") {
    return null;
  }
  const attachmentId = attachmentIdFromUrl(part.url);
  const url =
    attachmentId && part.mediaType.startsWith("image/")
      ? sharedAttachmentUrl(shareId, attachmentId)
      : "";
  return {
    type: "file",
    mediaType: part.mediaType,
    url,
    ...(typeof part.filename === "string" ? { filename: part.filename } : {}),
  };
}

/** One stored part as a viewer receives it, or null to drop it. */
function sharedPart(
  part: LoosePart,
  shareId: string,
): SharedChatMessagePart | null {
  switch (part.type) {
    case "text":
    case "reasoning": {
      const text = textOf(part, shareId);
      return text ? { type: part.type, ...text } : null;
    }
    case "step-start":
      return { type: "step-start" };
    case "file":
      return filePart(part, shareId);
    default:
      return part.type.startsWith("tool-") ? projectToolPart(part) : null;
  }
}

/** A stored message as a viewer of share `shareId` receives it. */
export function sharedMessage(
  message: ChatUIMessage,
  shareId: string,
): SharedChatMessage {
  const parts: SharedChatMessagePart[] = [];
  for (const part of message.parts as unknown[]) {
    if (
      part &&
      typeof part === "object" &&
      typeof (part as LoosePart).type === "string"
    ) {
      const shared = sharedPart(part as LoosePart, shareId);
      if (shared) {
        parts.push(shared);
      }
    }
  }
  return {
    id: message.id,
    role: message.role,
    parts,
    ...(message.metadata ? { metadata: sharedMetadata(message.metadata) } : {}),
  };
}

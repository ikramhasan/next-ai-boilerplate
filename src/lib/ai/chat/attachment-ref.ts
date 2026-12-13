/*
 * How an attachment travels to the model without its bytes.
 *
 * A stored user message keeps the browser URL (`/api/attachments/<id>`). When
 * the history becomes model input, each file part's data becomes the
 * reference `app-attachment://<id>`: a URL the AI SDK passes through
 * untouched (the chat model declares it supported), so only the reference
 * is written to workflow storage. The model wrapper (`model.ts`) swaps it for
 * the stored bytes inside the model step, right before the provider call.
 * Pure; runs in workflow context too.
 */

export const ATTACHMENT_REF_PROTOCOL = "app-attachment:";

const REF = /^app-attachment:\/\/([0-9a-f-]{36})$/;

export function attachmentRef(attachmentId: string): string {
  return `${ATTACHMENT_REF_PROTOCOL}//${attachmentId}`;
}

/** The attachment id in an `app-attachment://<id>` reference, or null. */
export function attachmentIdFromRef(ref: string): string | null {
  return REF.exec(ref)?.[1] ?? null;
}

/** Matches references, for the model's `supportedUrls`. */
export const ATTACHMENT_REF_PATTERN = /^app-attachment:\/\//;

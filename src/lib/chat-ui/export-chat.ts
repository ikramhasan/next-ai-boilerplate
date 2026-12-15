/*
 * Downloading a chat export (`GET /api/chats/<id>/export`). Fetched rather
 * than linked, so a failure becomes a toast instead of a saved error page.
 */

export type ChatExportFormat = "markdown" | "pdf" | "docx" | "html";

const FALLBACK_EXTENSIONS: Record<ChatExportFormat, string> = {
  markdown: "md",
  pdf: "pdf",
  docx: "docx",
  html: "html",
};

/** A refused or failed export; `busy` when trying again shortly may work. */
export class ChatExportError extends Error {
  readonly busy: boolean;
  constructor(status: number) {
    super(`Export failed: ${status}`);
    this.name = "ChatExportError";
    // 429: this user's limit; 503: the server is making other files.
    this.busy = status === 429 || status === 503;
  }
}

/** The name in `filename*=UTF-8''…`, else `filename="…"`, else null. */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // Fall through to the plain name.
    }
  }
  return /filename="([^"]*)"/i.exec(header)?.[1] ?? null;
}

/** Fetch the export and hand it to the browser as a download. */
export async function downloadChatExport(
  chatId: string,
  format: ChatExportFormat,
): Promise<void> {
  const response = await fetch(
    `/api/chats/${encodeURIComponent(chatId)}/export?format=${format}`,
    { cache: "no-store" },
  );
  if (!response.ok) {
    throw new ChatExportError(response.status);
  }
  const blob = await response.blob();
  const name =
    filenameFromDisposition(response.headers.get("content-disposition")) ??
    `chat.${FALLBACK_EXTENSIONS[format]}`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before letting go.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

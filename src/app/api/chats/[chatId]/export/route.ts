import { getRequestLocale } from "@/i18n/server";
import { trackFeature } from "@/lib/analytics/server";
import { EXPORT_CONTENT_SECURITY_POLICY } from "@/lib/attachments/response-policy";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";
import {
  exportChat,
  isExportFormat,
  isRenderedFormat,
} from "@/lib/chat-export/export";
import { ExportBusyError } from "@/lib/chat-export/render";
import { attachmentDisposition } from "@/lib/http/content-disposition";

/*
 * The owner's download of one chat: `?format=markdown|pdf|docx|html`
 * (`src/lib/chat-export/export.ts`). Someone else's chat is a 404 like a
 * missing one. Every format is limited per user, the compiled ones (PDF,
 * DOCX and HTML) more tightly; when the server is busy making others, it answers 503 to try
 * again shortly. Every file is a download, never a page of this site: the
 * HTML one is also sandboxed should a browser show it anyway.
 */

/** PDF, DOCX and HTML files one user may make per minute, together. */
const RENDER_RATE = { window: 60, max: 10 } as const;
/** Markdown files one user may make per minute. */
const MARKDOWN_RATE = { window: 60, max: 30 } as const;

function errorResponse(error: string, status: number, retryAfter?: number) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
      },
    },
  );
}

export const GET = withUser<RouteContext<"/api/chats/[chatId]/export">>(
  async (request, { params, user }) => {
    const format = new URL(request.url).searchParams.get("format");
    if (!isExportFormat(format)) {
      return errorResponse("unsupported_format", 400);
    }
    const limit = isRenderedFormat(format)
      ? await consumeRateLimit(`chat-export-render:${user.id}`, RENDER_RATE)
      : await consumeRateLimit(
          `chat-export-markdown:${user.id}`,
          MARKDOWN_RATE,
        );
    if (!limit.allowed) {
      return errorResponse("rate_limited", 429, limit.retryAfter);
    }
    const { chatId } = await params;
    let file: Awaited<ReturnType<typeof exportChat>>;
    try {
      file = await exportChat(user, chatId, format, await getRequestLocale());
    } catch (error) {
      if (error instanceof ExportBusyError) {
        return errorResponse("busy", 503, 5);
      }
      throw error;
    }
    if (!file) {
      return errorResponse("not_found", 404);
    }
    trackFeature(user.id, "export");
    return new Response(file.body, {
      headers: {
        "Content-Type": file.type,
        "Content-Disposition": attachmentDisposition(file.filename),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": EXPORT_CONTENT_SECURITY_POLICY,
      },
    });
  },
);

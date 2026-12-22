import { json } from "@/lib/attachments/http";
import {
  attachmentNotFound,
  attachmentVariant,
  serveAttachment,
} from "@/lib/attachments/serve";
import { getCurrentUser } from "@/lib/auth/session";
import { log } from "@/lib/log";
import { resolveShareAccess } from "@/lib/sharing/access";
import { findSharedImage } from "@/lib/sharing/viewer";

/*
 * An image of a shared chat, for the people the share is open to (invited
 * addresses, the owner, or anyone for a public share; signed out included,
 * so this is not `withUser`). Served only after `resolveShareAccess`
 * granted the share, and only for one of the owner's re-encoded WebP images
 * that a message on the snapshot's path shows. A missing or malformed id,
 * no access, a banned owner, a document, an image of a later message or of
 * another chat: all the same 404 with the same body. Documents are never
 * served here.
 *
 * `Cache-Control: private, no-cache` with the ETag: the browser revalidates
 * every time, so stopping sharing (or un-inviting) cuts access at once; the
 * 304 comes only after the access check.
 */

type Context = RouteContext<"/api/share/[shareId]/attachments/[attachmentId]">;

const CACHE_CONTROL = "private, no-cache";

export async function GET(request: Request, { params }: Context) {
  try {
    const { shareId, attachmentId } = await params;
    const variant = attachmentVariant(request);
    if (!variant) {
      return attachmentNotFound();
    }
    const viewer = await getCurrentUser();
    const resolved = await resolveShareAccess(shareId, viewer);
    if (!resolved) {
      return attachmentNotFound();
    }
    const row = await findSharedImage(resolved.share, attachmentId);
    if (!row) {
      return attachmentNotFound();
    }
    return await serveAttachment(request, row, {
      variant,
      cacheControl: CACHE_CONTROL,
    });
  } catch (error) {
    log.error("[api] unhandled error", error);
    return json(500, { error: "server_error" });
  }
}

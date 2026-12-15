import { getAdminChatAttachment } from "@/lib/admin/chats";
import {
  attachmentNotFound,
  attachmentVariant,
  serveAttachment,
} from "@/lib/attachments/serve";
import { withAdmin } from "@/lib/auth/route";

/*
 * An attachment of a user's chat, for an admin's read-only view of it
 * (`/admin/users/<id>/chats/<chatId>`). Served only when the attachment is
 * that user's, linked to that chat and ready; every read records the
 * `chat.view` of that chat first (`getAdminChatAttachment`). Everyone who
 * is not an admin, and every other attachment, gets the ordinary 404. The
 * response is the owner's route's (`serveAttachment`: our content type,
 * `nosniff`, a sandboxing CSP, a download for all but our WebP images),
 * but never stored by the browser.
 */

type Context =
  RouteContext<"/api/admin/users/[id]/chats/[chatId]/attachments/[attachmentId]">;

export const GET = withAdmin<Context>(async (request, { params, admin }) => {
  const { id, chatId, attachmentId } = await params;
  const variant = attachmentVariant(request);
  if (variant === null) {
    return attachmentNotFound();
  }
  const row = await getAdminChatAttachment(admin, {
    userId: id,
    chatId,
    attachmentId,
  });
  if (!row) {
    return attachmentNotFound();
  }
  return serveAttachment(request, row, {
    variant,
    cacheControl: "private, no-store",
  });
});

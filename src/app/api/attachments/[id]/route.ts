import { json } from "@/lib/attachments/http";
import {
  attachmentNotFound,
  attachmentVariant,
  serveAttachment,
} from "@/lib/attachments/serve";
import {
  deleteUnattachedAttachment,
  findServableAttachment,
} from "@/lib/attachments/store";
import { withUser } from "@/lib/auth/route";

/*
 * Serve or delete one of the signed-in user's attachments. Every lookup is a
 * single query on (id, user, ready), so an attachment that belongs to
 * someone else, does not exist, is still uploading, or has a malformed id
 * gets the same 404 with the same body. What is served, and with which
 * headers, is `serveAttachment` (`src/lib/attachments/serve.ts`), shared
 * with the admin's route.
 */

type Context = RouteContext<"/api/attachments/[id]">;

const notFound = attachmentNotFound;

// Content never changes for an id (a new upload is a new id), so the owner's
// browser may keep it; `private` keeps it out of shared caches.
const CACHE_CONTROL = "private, max-age=31536000, immutable";

export const GET = withUser<Context>(async (request, { params, user }) => {
  const { id } = await params;
  const variant = attachmentVariant(request);
  if (variant === null) {
    return notFound();
  }
  const row = await findServableAttachment({ id, userId: user.id });
  if (!row) {
    return notFound();
  }
  return serveAttachment(request, row, {
    variant,
    cacheControl: CACHE_CONTROL,
  });
});

export const DELETE = withUser<Context>(async (_request, { params, user }) => {
  const { id } = await params;
  const result = await deleteUnattachedAttachment({ id, userId: user.id });
  if (result === "not_found") {
    return notFound();
  }
  if (result === "attached") {
    return json(409, { error: "attached" });
  }
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
});

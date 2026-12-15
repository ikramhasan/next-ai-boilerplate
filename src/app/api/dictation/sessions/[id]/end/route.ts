import { withUser } from "@/lib/auth/route";
import { endDictation } from "@/lib/dictation/sessions";

/*
 * Close the user's dictation session and settle its charge to the time the
 * server measured since it started. No body is read. 204, also when it was
 * closed already; 404 for an id that is not the user's.
 */
export const POST = withUser<RouteContext<"/api/dictation/sessions/[id]/end">>(
  async (_request, { params, user }) => {
    const { id } = await params;
    return endDictation(user, id);
  },
);

import { getRequestLocale } from "@/i18n/server";
import { getChatRunDetails } from "@/lib/ai/chat/run-details";
import { withUser } from "@/lib/auth/route";

const notFound = () =>
  Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );

/*
 * The run inspector's data for a whole chat, loaded when the inspector
 * opens. Admins only (usage and run details are admin data): signed out, a
 * 401 like every chat route; any other user, a 404, as for a missing chat.
 * This route serves only the admin's own chats, on the account's standing
 * (`isAdmin`, like their own usage figures), not the admin area's passkey
 * check: it is their own conversation. Another user's chat is a 404 like a
 * missing one; it goes through the audited
 * `/api/admin/users/<id>/chats/<chatId>/runs` (`src/lib/admin/chats.ts`).
 */
export const GET = withUser<RouteContext<"/api/chats/[chatId]/runs">>(
  async (_request, { params, user }) => {
    if (!user.isAdmin) {
      return notFound();
    }
    const { chatId } = await params;
    const details = await getChatRunDetails(
      user.id,
      chatId,
      await getRequestLocale(),
    );
    if (!details) {
      return notFound();
    }
    return Response.json(details, { headers: { "Cache-Control": "no-store" } });
  },
);

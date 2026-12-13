import { startChatTurn } from "@/lib/ai/chat/start-turn";
import { withUser } from "@/lib/auth/route";

/*
 * Start a chat turn: a new message, a regenerate, or the answers to tool
 * approvals. Streams the turn's UI message stream; the run itself is
 * durable and finishes even if this response is cut. Contract and errors:
 * `src/lib/ai/chat/start-turn.ts` and `src/lib/ai/chat/request.ts`.
 */
export const POST = withUser(async (request, { user }) =>
  startChatTurn(request, user),
);

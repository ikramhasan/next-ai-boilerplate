import { startCompaction } from "@/lib/ai/chat/compact-now";
import { withUser } from "@/lib/auth/route";

/*
 * Summarize the conversation for the model now (`{ messageId }`, the latest
 * answer the browser shows). Answers 202 with the run's id once it started;
 * the browser follows it like an answer (`/runs/<runId>/stream`) and stops
 * it the same way.
 */
export const POST = withUser<RouteContext<"/api/chat/[chatId]/compact">>(
  async (request, { params, user }) => {
    const { chatId } = await params;
    return startCompaction(request, user, chatId);
  },
);

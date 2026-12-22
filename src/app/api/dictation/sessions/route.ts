import { trackFeature } from "@/lib/analytics/server";
import { withUser } from "@/lib/auth/route";
import { startDictationSession } from "@/lib/dictation/sessions";

/*
 * Open a dictation session: the checks, a metered `model_call` row charged
 * the full session cap, and a single-use temporary Soniox key (or a mock
 * session under `AI_MOCK`). 201 `DictationSession`, or a `DictationError`
 * (`src/lib/dictation/protocol.ts`). The audio never comes here.
 */
export const POST = withUser(async (_request, { user }) => {
  const response = await startDictationSession(user);
  if (response.ok) {
    trackFeature(user.id, "dictation");
  }
  return response;
});

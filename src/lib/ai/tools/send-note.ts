import { runTool } from "./run-tool";
import type { SendNoteInput, SendNoteOutput } from "./schemas";

/*
 * Example of a tool with a real side effect that needs the user's approval:
 * email a short note to the signed-in user's own address.
 *
 * - Approval: in the `ask` permission mode every call asks (`approval.ts`);
 *   the run ends with an approval request, and only an approved (signed)
 *   answer runs this step. In `bypass` mode it runs directly.
 * - Recipient: never from the model. The address is the run owner's, read
 *   from the database.
 * - Idempotent: the step can run twice (crash, retry). `sendNoteOnce` claims
 *   the effect by tool call id first and returns the recorded result if it
 *   already happened.
 */

export async function sendNoteToSelfStep(
  input: SendNoteInput,
  options: { toolCallId: string },
): Promise<SendNoteOutput> {
  "use step";
  return runTool(
    "sendNoteToSelf",
    input,
    options.toolCallId,
    async (context) => {
      const { sendNoteOnce } = await import("./send-note-effect");
      return sendNoteOnce({
        ...input,
        userId: context.userId,
        toolCallId: context.toolCallId,
      });
    },
  );
}

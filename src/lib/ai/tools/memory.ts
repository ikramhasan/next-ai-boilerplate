import { FatalError } from "workflow";
import { runTool } from "./run-tool";
import type {
  DeleteMemoryInput,
  DeleteMemoryOutput,
  SaveMemoryInput,
  SaveMemoryOutput,
} from "./schemas";

/*
 * The memory tools: save or delete one of the run owner's saved memories
 * (`src/lib/memory/store.ts`).
 *
 * - User: from the run (`ToolContext.userId`), never from the input; the
 *   chat the entry came from is the run's chat.
 * - Approval: in the `ask` mode a call asks when the conversation holds
 *   outside content (web results, app outputs, attachments), so a page
 *   cannot plant a "fact" that follows the user into every chat
 *   (`approval.ts`).
 * - Exactly once: the step can run twice. The store checks and records the
 *   tool call id in `tool_effect` in the same transaction as the change.
 * - A refusal (memory full, unknown id) will not get better on retry: it
 *   fails the call at once, in words the model reads.
 */

async function refusalsAsFatal<Output>(
  work: () => Promise<Output>,
): Promise<Output> {
  const { MemoryRefusal } = await import("@/lib/memory/store");
  try {
    return await work();
  } catch (error) {
    if (error instanceof MemoryRefusal) {
      throw new FatalError(error.message);
    }
    throw error;
  }
}

export async function saveMemoryStep(
  input: SaveMemoryInput,
  options: { toolCallId: string },
): Promise<SaveMemoryOutput> {
  "use step";
  return runTool("saveMemory", input, options.toolCallId, async (context) => {
    const { saveMemory } = await import("@/lib/memory/store");
    return refusalsAsFatal(() =>
      saveMemory({
        userId: context.userId,
        content: input.content,
        replaces: input.replaces,
        sourceChatId: context.chatId,
        effectKey: `saveMemory:${context.toolCallId}`,
      }),
    );
  });
}

export async function deleteMemoryStep(
  input: DeleteMemoryInput,
  options: { toolCallId: string },
): Promise<DeleteMemoryOutput> {
  "use step";
  return runTool("deleteMemory", input, options.toolCallId, async (context) => {
    const { deleteMemory } = await import("@/lib/memory/store");
    return refusalsAsFatal(() =>
      deleteMemory({
        userId: context.userId,
        ref: input.id,
        effectKey: `deleteMemory:${context.toolCallId}`,
      }),
    );
  });
}

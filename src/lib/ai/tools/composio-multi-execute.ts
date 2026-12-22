import { runTool } from "./run-tool";
import type { ComposioDataOutput, ComposioMultiExecuteInput } from "./schemas";

/*
 * `COMPOSIO_MULTI_EXECUTE_TOOL`: run up to 50 app actions found by search.
 *
 * - Approval: decided per call (`approval.ts`): in the `ask` mode a batch
 *   with a write runs only after the user approved it; read-only batches
 *   and the `bypass` mode run directly.
 * - At most once: a batch with a write claims the tool call id first and a
 *   re-run never calls Composio again (`multi-execute-effect.ts`).
 * - Charged: each action, from Composio's log (`metering.ts`).
 */

export async function composioMultiExecuteStep(
  input: ComposioMultiExecuteInput,
  options: { toolCallId: string },
): Promise<ComposioDataOutput> {
  "use step";
  return runTool(
    "COMPOSIO_MULTI_EXECUTE_TOOL",
    input,
    options.toolCallId,
    async (context) => {
      const { beforeAppCalls } = await import("./connection-gate");
      const { multiExecuteOnce } = await import("./multi-execute-effect");
      return multiExecuteOnce({
        userId: context.userId,
        chatId: context.chatId,
        toolCallId: context.toolCallId,
        args: input,
        beforeCall: () => beforeAppCalls(context, { sandbox: false }),
      });
    },
  );
}

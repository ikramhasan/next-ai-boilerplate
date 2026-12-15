import { runTool } from "./run-tool";
import type { RequestApprovalInput, RequestApprovalOutput } from "./schemas";

/*
 * Example of a tool that only asks: the model asks the user's permission
 * before significant work. In the `ask` permission mode it always asks
 * (`approval.ts`), so this step runs only after the user approved (a
 * decline never reaches it and the model reads a denial); in `bypass` mode
 * it runs at once. It has no side effect: running twice is safe.
 */

export async function requestApprovalStep(
  input: RequestApprovalInput,
  options: { toolCallId: string },
): Promise<RequestApprovalOutput> {
  "use step";
  return runTool("requestApproval", input, options.toolCallId, async () => ({
    approved: true as const,
  }));
}

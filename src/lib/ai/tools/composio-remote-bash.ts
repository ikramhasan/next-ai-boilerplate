import { runTool } from "./run-tool";
import type { ComposioDataOutput, ComposioRemoteBashInput } from "./schemas";

/*
 * `COMPOSIO_REMOTE_BASH_TOOL`: run the model's shell command in Composio's remote
 * sandbox. The sandbox can act through the user's connections, so it asks
 * for approval (`APPROVAL_TOOLS`) and runs at most once per call. What its
 * code uses is charged from Composio's log (`metering.ts`).
 */

export async function composioRemoteBashStep(
  input: ComposioRemoteBashInput,
  options: { toolCallId: string },
): Promise<ComposioDataOutput> {
  "use step";
  return runTool(
    "COMPOSIO_REMOTE_BASH_TOOL",
    input,
    options.toolCallId,
    async (context) => {
      const { beforeAppCalls } = await import("./connection-gate");
      const { sandboxOnce } = await import("./multi-execute-effect");
      return sandboxOnce(
        {
          ...context,
          beforeCall: () => beforeAppCalls(context, { sandbox: true }),
        },
        "COMPOSIO_REMOTE_BASH_TOOL",
        input,
      );
    },
  );
}

import { runTool } from "./run-tool";
import type { ComposioDataOutput, ComposioRemoteBashInput } from "./schemas";

/*
 * `COMPOSIO_REMOTE_BASH_TOOL`: run the model's shell command in Composio's remote
 * sandbox. The sandbox can act through the user's connections, so it asks
 * for approval (`APPROVAL_TOOLS`) and runs at most once per call.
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
      const { sandboxOnce } = await import("./multi-execute-effect");
      return sandboxOnce(context, "COMPOSIO_REMOTE_BASH_TOOL", input);
    },
  );
}

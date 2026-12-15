import { runTool } from "./run-tool";
import type { ComposioDataOutput, ComposioSearchToolsInput } from "./schemas";

/*
 * `COMPOSIO_SEARCH_TOOLS`: find the tools, plan and connection status for
 * a task in the user's apps. Read-only: Composio's `data`, capped. Runs in
 * the chat's Composio session, as the run's owner (`ToolContext`).
 */

export async function composioSearchToolsStep(
  input: ComposioSearchToolsInput,
  options: { toolCallId: string },
): Promise<ComposioDataOutput> {
  "use step";
  return runTool(
    "COMPOSIO_SEARCH_TOOLS",
    input,
    options.toolCallId,
    async (context) => {
      const { runReadOnlyMetaTool } = await import("./connection-calls");
      return runReadOnlyMetaTool(context, "COMPOSIO_SEARCH_TOOLS", input);
    },
  );
}

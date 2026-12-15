import { runTool } from "./run-tool";
import type {
  ComposioManageConnectionsInput,
  ManageConnectionsOutput,
} from "./schemas";

/*
 * `COMPOSIO_MANAGE_CONNECTIONS`: check the user's connections to apps and
 * start the missing ones. The chat shows a Connect card for each app that
 * needs connecting; the output is our own shape (`connection-output.ts`)
 * and never holds Composio's link. Starting a connection only leaves a
 * pending one at Composio, so running twice is harmless.
 */

export async function composioManageConnectionsStep(
  input: ComposioManageConnectionsInput,
  options: { toolCallId: string },
): Promise<ManageConnectionsOutput> {
  "use step";
  return runTool(
    "COMPOSIO_MANAGE_CONNECTIONS",
    input,
    options.toolCallId,
    async (context) => {
      const { manageConnections } = await import("./connection-calls");
      return manageConnections(context, input);
    },
  );
}

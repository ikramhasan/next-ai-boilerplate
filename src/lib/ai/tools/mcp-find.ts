import { runTool } from "./run-tool";
import type { FindServerToolsInput, FindServerToolsOutput } from "./schemas";

/*
 * `findServerTools`: what the user's own MCP servers can do, from the lists
 * we keep (`src/lib/mcp/store.ts`). It sends a server nothing of the
 * conversation, so it never asks.
 */

export async function findServerToolsStep(
  input: FindServerToolsInput,
  options: { toolCallId: string },
): Promise<FindServerToolsOutput> {
  "use step";
  return runTool(
    "findServerTools",
    input,
    options.toolCallId,
    async (context) => {
      const { searchServers } = await import("@/lib/mcp/find");
      return searchServers(context.userId, input);
    },
  );
}

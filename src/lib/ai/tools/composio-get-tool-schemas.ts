import { runTool } from "./run-tool";
import type {
  ComposioDataOutput,
  ComposioGetToolSchemasInput,
} from "./schemas";

/*
 * `COMPOSIO_GET_TOOL_SCHEMAS`: the input schemas of tools found by search.
 * Read-only: Composio's `data`, capped.
 */

export async function composioGetToolSchemasStep(
  input: ComposioGetToolSchemasInput,
  options: { toolCallId: string },
): Promise<ComposioDataOutput> {
  "use step";
  return runTool(
    "COMPOSIO_GET_TOOL_SCHEMAS",
    input,
    options.toolCallId,
    async (context) => {
      const { runReadOnlyMetaTool } = await import("./connection-calls");
      return runReadOnlyMetaTool(context, "COMPOSIO_GET_TOOL_SCHEMAS", input);
    },
  );
}

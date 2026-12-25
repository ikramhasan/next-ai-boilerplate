import { runTool } from "./run-tool";
import type {
  ReadServerResourceInput,
  ReadServerResourceOutput,
} from "./schemas";

/*
 * `readServerResource`: read one resource of the user's server. Reading
 * changes nothing by definition, but a uri the model wrote can carry the
 * conversation to the server: only a listed one is read without asking
 * (`approval.ts`).
 */

export async function readServerResourceStep(
  input: ReadServerResourceInput,
  options: { toolCallId: string; abortSignal?: AbortSignal },
): Promise<ReadServerResourceOutput> {
  "use step";
  return runTool(
    "readServerResource",
    input,
    options.toolCallId,
    async (context) => {
      const { readResource } = await import("@/lib/mcp/calls");
      return readResource(context, input, options.abortSignal);
    },
  );
}

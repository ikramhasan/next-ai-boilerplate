import { runTool } from "./run-tool";
import type { SaveFileInput, SaveFileOutput } from "./schemas";

/*
 * `saveFile`: keep a file the sandbox made as an attachment of the answer,
 * in our storage. The model then places it in its text (`markdown` in the
 * output). No approval: the file only enters the user's own chat.
 */

export async function saveFileStep(
  input: SaveFileInput,
  options: { toolCallId: string },
): Promise<SaveFileOutput> {
  "use step";
  return runTool("saveFile", input, options.toolCallId, async (context) => {
    const { saveSandboxFile } = await import("./save-file-store");
    return saveSandboxFile(input, context);
  });
}

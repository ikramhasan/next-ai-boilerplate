import { runTool } from "./run-tool";
import type {
  ReadWebPageInput,
  ReadWebPageOutput,
  SearchWebInput,
  SearchWebOutput,
} from "./schemas";

/*
 * The web tools (TinyFish): search the web, and read a page. Read-only, so
 * a step that runs twice only repeats a lookup. Each step first checks the
 * run's budget of lookups; reading a page also checks that its address
 * appeared in the chat (`web-store.ts`, `web-urls.ts`). Server code is
 * imported inside the step body: this file is reachable from the workflow.
 */

export async function searchWebStep(
  input: SearchWebInput,
  options: { toolCallId: string },
): Promise<SearchWebOutput> {
  "use step";
  return runTool("searchWeb", input, options.toolCallId, async (context) => {
    const { assertWebBudget } = await import("./web-store");
    await assertWebBudget(context);
    const { searchTheWeb } = await import("./web-client");
    return searchTheWeb(input, context);
  });
}

export async function readWebPageStep(
  input: ReadWebPageInput,
  options: { toolCallId: string },
): Promise<ReadWebPageOutput> {
  "use step";
  return runTool("readWebPage", input, options.toolCallId, async (context) => {
    const { assertKnownUrl, assertWebBudget } = await import("./web-store");
    const url = await assertKnownUrl(context, input.url);
    await assertWebBudget(context);
    const { readPage } = await import("./web-client");
    return readPage(url, context);
  });
}

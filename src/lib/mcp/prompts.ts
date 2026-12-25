import "server-only";
import type { PromptMessage } from "@modelcontextprotocol/client";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";
import { withServer } from "./connection";
import { MCP_TIMEOUTS } from "./limits";
import { findServer } from "./store";
import { cut, visibleText } from "./text";

/*
 * A server's prompts: templates the user picks, never the model. The result
 * goes into the user's own draft, where they read it before they send it.
 */

function textOf({ content }: PromptMessage): string {
  switch (content.type) {
    case "text":
      return content.text;
    case "resource":
      return "text" in content.resource ? content.resource.text : "";
    case "resource_link":
      return content.uri;
    default:
      return "";
  }
}

/** Null: no such server. Throws like any contact with a server. */
export async function getPromptText(
  userId: string,
  input: { id: string; prompt: string; arguments: Record<string, string> },
): Promise<string | null> {
  const row = await findServer(userId, input.id);
  if (!row) {
    return null;
  }
  const { messages } = await withServer(row, ({ client }) =>
    client.getPrompt(
      { name: input.prompt, arguments: input.arguments },
      { timeout: MCP_TIMEOUTS.setup },
    ),
  );
  return visibleText(messages.map(textOf).filter(Boolean).join("\n\n")).slice(
    0,
    MAX_MESSAGE_CHARS,
  );
}

/** Values the server suggests for one argument; none when it cannot. */
export async function completeArgument(
  userId: string,
  input: {
    id: string;
    prompt: string;
    argument: string;
    value: string;
    arguments: Record<string, string>;
  },
): Promise<string[]> {
  const row = await findServer(userId, input.id);
  if (!row?.catalogue.completions) {
    return [];
  }
  const { completion } = await withServer(row, ({ client }) =>
    client.complete(
      {
        ref: { type: "ref/prompt", name: input.prompt },
        argument: { name: input.argument, value: input.value },
        context: { arguments: input.arguments },
      },
      { timeout: MCP_TIMEOUTS.setup },
    ),
  );
  return completion.values
    .slice(0, 20)
    .flatMap((value) => cut(value, 200) ?? []);
}

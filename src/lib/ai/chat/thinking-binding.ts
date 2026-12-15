import { canonicalJson } from "./canonical-prompt";
import type { ModelCallOptions, ModelStreamPart } from "./model-types";

/*
 * Anthropic binds each thinking block to the conversation that produced it:
 * the system prompt, the tool definitions and every message before it. A
 * request whose history changed under a block is refused ("Invalid
 * `signature` in `thinking` block").
 *
 * Messages never change (`history.ts`, `canonical-prompt.ts`), but the
 * system prompt and the tools change when the app does. So every thinking
 * block is tagged with a fingerprint of the system prompt and tools it was
 * produced under (`tagThinking`, on the provider's stream), and each request
 * leaves out the thinking made under anything else (`withoutStaleThinking`):
 * the leading run of thinking blocks up to the last stale one, which
 * Anthropic allows (removing thinking from the front keeps every later block
 * valid). Text, tool calls and tool results are always sent as they are.
 * Blocks stored before the tags existed have none and count as stale.
 */

type Prompt = ModelCallOptions["prompt"];
type PromptMessage = Prompt[number];
type ProviderMetadata = Record<string, Record<string, unknown>>;

const encoder = new TextEncoder();

/** Where the tag lives: our namespace, which the provider never reads. */
const APP = "app";
const TAG = "promptFingerprint";

type Tool = NonNullable<ModelCallOptions["tools"]>[number];

/** A tool as Anthropic binds it: everything but its cache markers. */
function toolIdentity(tool: Tool): Tool {
  const { providerOptions: _cacheMarkers, ...identity } = tool as Tool & {
    providerOptions?: unknown;
  };
  return canonicalJson(identity as Tool);
}

/**
 * The system prompt and tools of a call, as the request will carry them,
 * hashed. Tool order and cache markers don't count: Anthropic binds tools
 * as a name-sorted set, and cache markers are outside the binding.
 */
export async function promptFingerprint(
  options: Pick<ModelCallOptions, "prompt" | "tools">,
): Promise<string> {
  const system: string[] = [];
  for (const message of options.prompt) {
    if (message.role !== "system") {
      break;
    }
    system.push(message.content);
  }
  const tools = (options.tools ?? [])
    .map(toolIdentity)
    .sort((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(JSON.stringify({ system, tools })),
  );
  return Array.from(new Uint8Array(digest).subarray(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function fingerprintOf(metadata: unknown): string | undefined {
  const app = (metadata as ProviderMetadata | undefined)?.[APP];
  const tag = app?.[TAG];
  return typeof tag === "string" ? tag : undefined;
}

/**
 * Tag a thinking part of the provider's stream with the call's fingerprint.
 * Only parts that already carry metadata: the SDK keeps a reasoning part's
 * metadata from the last stream part that has any, so a tag on a part
 * without it would replace the signature.
 */
export function tagThinking(
  part: ModelStreamPart,
  fingerprint: string,
): ModelStreamPart {
  if (
    (part.type !== "reasoning-start" &&
      part.type !== "reasoning-delta" &&
      part.type !== "reasoning-end") ||
    part.providerMetadata == null
  ) {
    return part;
  }
  const metadata = part.providerMetadata as ProviderMetadata;
  return {
    ...part,
    providerMetadata: {
      ...metadata,
      [APP]: { ...metadata[APP], [TAG]: fingerprint },
    } as typeof part.providerMetadata,
  };
}

function isThinking(part: unknown): boolean {
  return (part as { type?: unknown }).type === "reasoning";
}

/** The position (among thinking blocks) of the last stale one, or -1. */
function lastStaleThinking(prompt: Prompt, fingerprint: string): number {
  let lastStale = -1;
  let index = 0;
  for (const message of prompt) {
    if (message.role !== "assistant") {
      continue;
    }
    for (const part of message.content) {
      if (!isThinking(part)) {
        continue;
      }
      if (fingerprintOf(part.providerOptions) !== fingerprint) {
        lastStale = index;
      }
      index++;
    }
  }
  return lastStale;
}

/** The prompt without its first `count` thinking blocks. */
function dropLeadingThinking(prompt: Prompt, count: number): Prompt {
  let seen = 0;
  const kept: PromptMessage[] = [];
  for (const message of prompt) {
    if (message.role !== "assistant") {
      kept.push(message);
      continue;
    }
    const content = message.content.filter(
      (part) => !(isThinking(part) && seen++ < count),
    );
    if (content.length === message.content.length) {
      kept.push(message);
    } else if (content.length > 0) {
      kept.push({ ...message, content });
    }
  }
  return kept;
}

/**
 * The prompt without the thinking made under another system prompt or tool
 * set: every thinking block up to and including the last stale one. An
 * assistant message left empty goes too. Returns how many blocks it left
 * out.
 */
export function withoutStaleThinking(
  prompt: Prompt,
  fingerprint: string,
): { prompt: Prompt; dropped: number } {
  const dropped = lastStaleThinking(prompt, fingerprint) + 1;
  return dropped === 0
    ? { prompt, dropped }
    : { prompt: dropLeadingThinking(prompt, dropped), dropped };
}

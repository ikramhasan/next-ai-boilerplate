import type { ModelMessage, ToolApprovalStatus } from "ai";
import { getWorkflowMetadata } from "workflow";
import type { ToolPermissionMode } from "@/lib/connections/types";
import { log } from "@/lib/log";
import {
  APPROVAL_TOOLS,
  CONNECTION_TOOLS,
  MEMORY_TOOLS,
  MULTI_EXECUTE_TOOL,
  SERVER_CALL_TOOLS,
  SERVER_TOOLS,
  type ServerCallTool,
  WEB_TOOLS,
} from "./schemas";
import { textOfParts, urlKey, urlKeysIn, urlsOfOutput } from "./web-urls";

/*
 * Which tool calls wait for the user's approval.
 *
 * The decision is made per call, in workflow context, by the agent's
 * `toolApproval` function (`chatToolApproval`, passed to `stream()` in
 * `src/workflows/chat-turn.ts`):
 *
 * - `ask` (the default): `sendNoteToSelf`, `requestApproval` and the two
 *   sandbox tools (`COMPOSIO_REMOTE_*`) always ask;
 *   `COMPOSIO_MULTI_EXECUTE_TOOL` asks when its batch holds a tool that is
 *   not read-only (unknown tools and Composio's own count as writes), or an
 *   address that did not appear in the chat (`hasUnknownUrl`); `saveMemory`
 *   and `deleteMemory` ask when the conversation holds outside content (a web
 *   or connection tool's result, an attachment, or a summary, which may
 *   carry any of them: `hasOutsideContent`), so
 *   a page or an app's output cannot plant a "fact" that then follows the
 *   user into every chat; a call to one of the user's own servers asks
 *   unless the user lets that very tool run without asking (a server's
 *   claim that a tool only reads is never enough), and reading a resource
 *   asks unless the server listed exactly that one (`runsUnasked`);
 *   nothing else asks.
 * - `bypass`: nothing asks.
 *
 * The mode is the user's setting, read on the server when the turn starts
 * and fixed for the run (`ChatTurnInput.permissionMode`, `run.permission_mode`).
 * Classifying a batch needs Postgres and maybe Composio, so it runs as a
 * step (`classifyForApproval`): its result is recorded, and a replay of the
 * run decides the same way. Outside content is read from the `messages`
 * the agent passes: the run's input history and the steps of this run so
 * far (its earlier tool results included), so "search, then save" within
 * one run asks too. A replay sees the same messages and decides the same.
 *
 * Approving is never decided here: an approval request is signed by the
 * agent and only the user's answer to it (checked against the stored,
 * signed request) lets the call run. A call that already has an approval
 * request in the conversation always counts as needing approval, so an
 * approved call runs in the continuation even if the mode or the tool's
 * classification changed since.
 */

/** What a batch's classification says about one tool. */
export interface ToolWriteClass {
  slug: string;
  readOnly: boolean;
}

/**
 * Pure: whether a call needs approval. `classified` is the batch's
 * classification (multi-execute only; null: unknown, so it asks);
 * `outsideContent`, whether the conversation holds outside content (the
 * memory tools only).
 */
export function approvalNeeded(
  mode: ToolPermissionMode,
  toolName: string,
  classified: readonly ToolWriteClass[] | null,
  outsideContent = false,
): boolean {
  if (mode === "bypass") {
    return false;
  }
  if (APPROVAL_TOOLS.has(toolName)) {
    return true;
  }
  if (MEMORY_TOOLS.has(toolName)) {
    return outsideContent;
  }
  if (toolName === MULTI_EXECUTE_TOOL) {
    return (
      classified === null ||
      classified.length === 0 ||
      classified.some((tool) => !tool.readOnly || isMetaTool(tool.slug))
    );
  }
  return false;
}

/**
 * Composio's own tools (`COMPOSIO_*`) inside a batch: they reach the sandbox
 * and the user's connections, so what Composio tags them does not count.
 */
function isMetaTool(slug: string): boolean {
  return /^composio_/i.test(slug);
}

/** Words that make an argument's name an address's ("page_url", "siteLink"). */
const ADDRESS_WORDS = new Set([
  "domain",
  "domains",
  "endpoint",
  "host",
  "hostname",
  "href",
  "link",
  "links",
  "site",
  "uri",
  "uris",
  "url",
  "urls",
  "webhook",
  "website",
]);

function namesAddress(name: string): boolean {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => ADDRESS_WORDS.has(word));
}

/** Text that can be an address: a dotted name, or anything with a scheme. */
const MAY_BE_ADDRESS = /:\/\/|[^\s.]\.[^\s.]/;

/**
 * An address in any other text: with its scheme, or a host (a name or an
 * IPv4 address, perhaps with a port) and a path or query. A bare name
 * ("report.pdf") is not told from one.
 */
const WRITTEN_URL =
  /https?:\/\/\S+|(?<![@\p{L}\p{N}.-])(?:[\p{L}\p{N}.-]+\.\p{L}{2,}|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?[/?]\S*/giu;
const PUNCTUATION_AFTER = /[.,;:!?)\]}'"*_>]+$/;

/**
 * The key (`urlKey`) of an address exactly as a tool would get it, or null
 * when it says more than the page it names: a user name, a fragment, or
 * anything a URL does not hold (spaces, bars, braces). A tool gets the whole
 * value, so each of those could carry words to a page that is known.
 */
function exactKey(address: string): string | null {
  if (/[\s<>"'`\\{}|^#]/.test(address)) {
    return null;
  }
  // `parseWebUrl` refuses a user name.
  return urlKey(address);
}

/** The key of every address in a call's arguments; null for a suspect one. */
function addressesIn(value: unknown, name = ""): (string | null)[] {
  if (typeof value === "string") {
    const text = value.trim();
    if (namesAddress(name) && MAY_BE_ADDRESS.test(text)) {
      return [exactKey(text)];
    }
    return [...text.matchAll(WRITTEN_URL)].map((match) =>
      exactKey(match[0].replace(PUNCTUATION_AFTER, "")),
    );
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => addressesIn(item, name));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) =>
      addressesIn(item, key),
    );
  }
  return [];
}

/** The keys of the addresses in one message that the model did not write. */
function knownKeysIn(message: ModelMessage): string[] {
  if (message.role === "user") {
    return [
      ...urlKeysIn(
        typeof message.content === "string"
          ? message.content
          : textOfParts(message.content),
      ),
    ];
  }
  if (!Array.isArray(message.content)) {
    return [];
  }
  const parts = message.content as readonly {
    type: string;
    toolName?: unknown;
    output?: { value?: unknown };
  }[];
  return parts
    .filter(
      (part) => part.type === "tool-result" && WEB_RESULTS.has(part.toolName),
    )
    .flatMap((part) => [...urlsOfOutput(part.output?.value).keys()]);
}

/**
 * Pure: whether a batch's arguments hold an address that did not appear in
 * the chat: in the user's messages, or in a web tool's results. A tool that
 * only reads can still fetch the address it is given, so one the model wrote
 * itself could carry the conversation out (`web-urls.ts` says why an address
 * that already appeared cannot). Connected apps' results do not count: a
 * search echoes the words it was given, addresses included.
 */
export function hasUnknownUrl(
  input: unknown,
  messages: readonly ModelMessage[],
): boolean {
  const tools = (input as { tools?: unknown } | null)?.tools;
  const wanted = Array.isArray(tools)
    ? tools.flatMap((tool) =>
        addressesIn((tool as { arguments?: unknown } | null)?.arguments),
      )
    : [];
  if (wanted.length === 0) {
    return false;
  }
  const known = new Set(messages.flatMap(knownKeysIn));
  return wanted.some((key) => key === null || !known.has(key));
}

const WEB_RESULTS: ReadonlySet<unknown> = new Set(WEB_TOOLS);

/** The tool slugs of a multi-execute input (as the model sent it). */
export function multiExecuteSlugs(input: unknown): string[] {
  const tools = (input as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) {
    return [];
  }
  return tools.map((tool) => {
    const slug = (tool as { tool_slug?: unknown } | null)?.tool_slug;
    return typeof slug === "string" ? slug : "";
  });
}

/** Tools whose results are written by someone other than the user. */
const OUTSIDE_TOOLS: ReadonlySet<string> = new Set([
  ...WEB_TOOLS,
  ...CONNECTION_TOOLS,
  ...SERVER_TOOLS,
]);

/**
 * Pure: whether the conversation holds content the user did not write: a
 * result of a web tool (`WEB_TOOLS`) or a connection tool
 * (`CONNECTION_TOOLS`), a file in a user message (an attachment), or a
 * summary of the conversation (`compaction.ts`): what it replaced may have
 * held any of them, and instructions can survive in it. Reads
 * the agent's messages (model messages, or the provider prompt the agent
 * builds step by step: both shapes have these parts).
 */
export function hasOutsideContent(messages: readonly ModelMessage[]): boolean {
  return messages.some((message) => {
    if (!Array.isArray(message.content)) {
      return false;
    }
    const parts = message.content as readonly {
      type: string;
      toolName?: unknown;
      providerOptions?: { anthropic?: { type?: unknown } };
    }[];
    if (message.role === "user") {
      return parts.some(
        (part) => part.type === "file" || part.type === "image",
      );
    }
    return parts.some(
      (part) =>
        part.providerOptions?.anthropic?.type === "compaction" ||
        (part.type === "tool-result" &&
          typeof part.toolName === "string" &&
          OUTSIDE_TOOLS.has(part.toolName)),
    );
  });
}

/** Whether the conversation already holds an approval request for the call. */
export function hasApprovalRequest(
  messages: readonly ModelMessage[],
  toolCallId: string,
): boolean {
  return messages.some(
    (message) =>
      message.role === "assistant" &&
      Array.isArray(message.content) &&
      message.content.some(
        (part) =>
          part.type === "tool-approval-request" &&
          part.toolCallId === toolCallId,
      ),
  );
}

/**
 * Classify a batch's tools for the approval decision. A step: Postgres
 * (`connection_tool`) and maybe Composio. Unknown tools come back as writes.
 */
async function classifyForApproval(slugs: string[]): Promise<ToolWriteClass[]> {
  "use step";
  const { classifyTools } = await import("@/lib/connections/tools");
  const classified = await classifyTools(slugs);
  return classified.map(({ slug, readOnly }) => ({ slug, readOnly }));
}

type Classify = (slugs: string[]) => Promise<ToolWriteClass[]>;

function isServerCall(toolName: string): toolName is ServerCallTool {
  return (SERVER_CALL_TOOLS as readonly string[]).includes(toolName);
}

/** Whether a call to one of the user's servers runs without asking. A step. */
async function classifyServerCall(
  toolName: ServerCallTool,
  input: unknown,
): Promise<boolean> {
  "use step";
  const { waitForActiveRun } = await import("@/lib/ai/chat/usage-store");
  const { runsUnasked } = await import("@/lib/mcp/calls");
  const { userId } = await waitForActiveRun(
    getWorkflowMetadata().workflowRunId,
  );
  return runsUnasked(userId, toolName, (input ?? {}) as { server?: unknown });
}

type ClassifyServer = typeof classifyServerCall;

/**
 * The agent's `toolApproval`: a per-call decision from the run's mode, the
 * tool and (multi-execute) its batch. Runs in workflow context; the only
 * I/O is the classification step. Deterministic on replay: the mode comes
 * from the run's input, the call from the recorded model step and the
 * classification from the recorded step result.
 */
export function chatToolApproval(
  mode: ToolPermissionMode,
  classify: Classify = classifyForApproval,
  classifyServer: ClassifyServer = classifyServerCall,
) {
  // A step that failed for good: ask rather than run unchecked.
  const known = <T>(work: Promise<T>): Promise<T | null> =>
    work.catch((error: unknown) => {
      log.error("[chat] could not classify a tool call", error);
      return null;
    });
  const asks = async (
    { toolName, input }: { toolName: string; input: unknown },
    messages: ModelMessage[],
  ): Promise<boolean> => {
    if (mode === "bypass") {
      return false;
    }
    if (toolName === MULTI_EXECUTE_TOOL) {
      const classified = await known(classify(multiExecuteSlugs(input)));
      return (
        approvalNeeded(mode, toolName, classified) ||
        hasUnknownUrl(input, messages)
      );
    }
    if (isServerCall(toolName)) {
      return (await known(classifyServer(toolName, input))) !== true;
    }
    const outsideContent =
      MEMORY_TOOLS.has(toolName) && hasOutsideContent(messages);
    return approvalNeeded(mode, toolName, null, outsideContent);
  };
  return async ({
    toolCall,
    messages,
  }: {
    toolCall: { toolCallId: string; toolName: string; input: unknown };
    messages: ModelMessage[];
  }): Promise<ToolApprovalStatus> => {
    // Asked before (this is the continuation that runs it): it still needs
    // the approval, so only the user's signed answer runs it.
    if (hasApprovalRequest(messages, toolCall.toolCallId)) {
      return "user-approval";
    }
    return (await asks(toolCall, messages))
      ? "user-approval"
      : "not-applicable";
  };
}

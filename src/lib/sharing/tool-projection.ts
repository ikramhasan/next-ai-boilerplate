import type { z } from "zod";
import {
  askUserInput,
  askUserOutput,
  type ChatToolName,
  callServerToolInput,
  callServerToolOutput,
  composioGetToolSchemasInput,
  composioManageConnectionsInput,
  composioManageConnectionsOutput,
  composioMultiExecuteInput,
  composioRemoteBashInput,
  composioRemoteWorkbenchInput,
  currentTimeInput,
  currentTimeOutput,
  deleteMemoryInput,
  deleteMemoryOutput,
  findServerToolsInput,
  findServerToolsOutput,
  readServerResourceInput,
  readWebPageInput,
  readWebPageOutput,
  requestApprovalInput,
  requestApprovalOutput,
  saveFileInput,
  saveFileOutput,
  saveMemoryInput,
  saveMemoryOutput,
  searchWebInput,
  searchWebOutput,
  sendNoteInput,
  sendNoteOutput,
} from "@/lib/ai/tools/schemas";
import { parseWebUrl } from "@/lib/ai/tools/web-urls";
import type {
  SharedChatMessagePart,
  SharedMultiExecuteOutput,
  SharedSandboxOutput,
  SharedServerOutput,
  SharedToolSchemas,
} from "./types";

/*
 * What a viewer of a shared chat receives of each tool call. Pure.
 *
 * Default-deny: a tool part is projected field by field from what its
 * schemas allow, and dropped when its tool has no projection (a dynamic
 * tool, a tool from an older release), when its input or output does not
 * parse, or when its state is unknown. The table is keyed by tool name with
 * a mapped type over `ChatToolName` (like `TOOL_PRESENTATION`), so adding a
 * tool does not compile until someone decides what a viewer may see of it
 * (its entry here and in `SharedToolSchemas`).
 *
 * Kept: what the conversation said (the model's input, the user's answers,
 * what a tool returned about the world), the call id, its state and the
 * approval decision. Dropped: anything about the owner rather than the
 * conversation (their email address, their own time zone), provider
 * metadata, approval signatures, raw input text, and error details (a
 * failed call says only that it failed).
 *
 * Web tools: the query, and each page's address and title (the answer's
 * sources); never snippets or a page's text. Memory: that an entry was
 * saved, updated or removed; never its text or id (facts about the owner). Connections: which apps and
 * which actions were involved and whether it worked; never arguments, what
 * an app returned, account or connection ids, sessions or links. The owner's
 * own MCP servers: that one was used and whether it worked, not even which.
 */

type SharedInput<Name extends ChatToolName> = SharedToolSchemas[Name]["input"];
type SharedOutput<Name extends ChatToolName> =
  SharedToolSchemas[Name]["output"];

interface ToolProjection<Name extends ChatToolName> {
  /** The input a viewer receives; undefined when it does not parse. */
  input: (input: unknown) => SharedInput<Name> | undefined;
  /**
   * The output a viewer receives, given the projected input; undefined
   * when it does not parse.
   */
  output: (
    output: unknown,
    input: SharedInput<Name> | undefined,
  ) => SharedOutput<Name> | undefined;
}

type ToolProjections = { [Name in ChatToolName]: ToolProjection<Name> };

/** The value as `schema` reads it (unknown keys stripped), else undefined. */
function parsed<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.infer<Schema> | undefined {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}

/** An http(s) address as the web tools stored it, else null. */
function webUrl(value: string): string | null {
  return parseWebUrl(value) ? value : null;
}

/** Toolkit and tool slugs: provider identifiers, nothing else. */
const SLUG = /^[A-Za-z0-9_]{1,200}$/;

function slugsIn(values: unknown[]): string[] {
  return [
    ...new Set(
      values.filter(
        (value): value is string =>
          typeof value === "string" && SLUG.test(value),
      ),
    ),
  ];
}

/** The apps a tool search found, from Composio's loosely typed data. */
function searchedToolkits(output: unknown): string[] | undefined {
  if (!output || typeof output !== "object") {
    return undefined;
  }
  const data = output as {
    toolkit_connection_statuses?: unknown;
    results?: unknown;
  };
  const found: unknown[] = [];
  if (Array.isArray(data.toolkit_connection_statuses)) {
    for (const status of data.toolkit_connection_statuses) {
      found.push((status as { toolkit?: unknown } | null)?.toolkit);
    }
  }
  if (found.length === 0 && Array.isArray(data.results)) {
    for (const result of data.results) {
      const toolkits = (result as { toolkits?: unknown } | null)?.toolkits;
      if (Array.isArray(toolkits)) {
        found.push(...toolkits);
      }
    }
  }
  return slugsIn(found).slice(0, 20);
}

/** Only whether it is known that the code ran. */
function sandboxOutcome(output: unknown): SharedSandboxOutput {
  const outcome = (output as { outcome?: unknown } | null)?.outcome;
  return { outcome: outcome === "unknown" ? "unknown" : "done" };
}

/** How a batch went, from Composio's data or our unknown-outcome output. */
function multiExecuteOutcome(output: unknown): SharedMultiExecuteOutput {
  const data = output as {
    outcome?: unknown;
    results?: unknown;
    error_count?: unknown;
  } | null;
  if (data?.outcome === "unknown") {
    return { outcome: "unknown" };
  }
  if (typeof data?.error_count === "number" && data.error_count >= 0) {
    return { outcome: "done", failed: Math.floor(data.error_count) };
  }
  const results = Array.isArray(data?.results) ? data.results : [];
  const failed = results.filter((result) => {
    const error = (result as { error?: unknown } | null)?.error;
    return error !== null && error !== undefined && error !== "";
  }).length;
  return { outcome: "done", failed };
}

/** Only the provider's logo host, as the app's CSP allows it. */
const LOGO_PREFIX = "https://logos.composio.dev/";

/** Only whether the owner's server did what it was asked. */
function serverOutcome(output: unknown): SharedServerOutput | undefined {
  const answer = parsed(callServerToolOutput, output);
  return answer ? { worked: answer.outcome === "done" } : undefined;
}

const TOOL_PROJECTIONS: ToolProjections = {
  getCurrentTime: {
    input: (input) => parsed(currentTimeInput, input),
    output: (output, input) => {
      const time = parsed(currentTimeOutput, output);
      if (!time) {
        return undefined;
      }
      // No zone asked for: the time is in the owner's own zone, which says
      // where they are. Only the instant remains.
      if (input?.timeZone === undefined) {
        return { iso: time.iso };
      }
      // `userTimeZone` is left out: it would say the zone is the owner's.
      return {
        iso: time.iso,
        timeZone: time.timeZone,
        local: time.local,
        utcOffset: time.utcOffset,
      };
    },
  },
  sendNoteToSelf: {
    // The note the model wrote is conversation content.
    input: (input) => parsed(sendNoteInput, input),
    output: (output) => {
      const sent = parsed(sendNoteOutput, output);
      // `to` is the owner's email address: it never leaves the server.
      return sent ? { sent: sent.sent, sentAt: sent.sentAt } : undefined;
    },
  },
  requestApproval: {
    input: (input) => parsed(requestApprovalInput, input),
    output: (output) => parsed(requestApprovalOutput, output),
  },
  askUser: {
    // Questions and answers are conversation content.
    input: (input) => parsed(askUserInput, input),
    output: (output) => parsed(askUserOutput, output),
  },
  searchWeb: {
    input: (input) => parsed(searchWebInput, input),
    output: (output) => {
      const found = parsed(searchWebOutput, output);
      if (!found) {
        return undefined;
      }
      return {
        query: found.query,
        results: found.results.flatMap((result) => {
          const url = webUrl(result.url);
          return url ? [{ title: result.title, url }] : [];
        }),
      };
    },
  },
  readWebPage: {
    input: (input) => parsed(readWebPageInput, input),
    output: (output) => {
      const page = parsed(readWebPageOutput, output);
      const url = page ? webUrl(page.url) : null;
      // Never the page's text, description or links.
      return page && url ? { url, title: page.title } : undefined;
    },
  },
  COMPOSIO_SEARCH_TOOLS: {
    // The model's task descriptions and known fields may name people,
    // addresses or ids: nothing of the input leaves.
    input: (input) => (input && typeof input === "object" ? {} : undefined),
    output: (output) => {
      const toolkits = searchedToolkits(output);
      return toolkits ? { toolkits } : undefined;
    },
  },
  COMPOSIO_GET_TOOL_SCHEMAS: {
    input: (input) => {
      const call = parsed(composioGetToolSchemasInput, input);
      return call ? { tool_slugs: slugsIn(call.tool_slugs) } : undefined;
    },
    // What the instructions say is the provider's, not the conversation's.
    output: () => ({}),
  },
  COMPOSIO_MANAGE_CONNECTIONS: {
    input: (input) => {
      const call = parsed(composioManageConnectionsInput, input);
      return call ? { toolkits: slugsIn(call.toolkits) } : undefined;
    },
    output: (output) => {
      const answer = parsed(composioManageConnectionsOutput, output);
      if (!answer) {
        return undefined;
      }
      // Not the sentence (`message`, for the model) nor the instructions.
      return {
        connections: answer.connections.flatMap((connection) =>
          SLUG.test(connection.toolkit)
            ? [
                {
                  toolkit: connection.toolkit,
                  name: connection.name.slice(0, 100),
                  logoUrl: connection.logoUrl?.startsWith(LOGO_PREFIX)
                    ? connection.logoUrl
                    : null,
                  status: connection.status,
                },
              ]
            : [],
        ),
      };
    },
  },
  COMPOSIO_MULTI_EXECUTE_TOOL: {
    input: (input) => {
      const call = parsed(composioMultiExecuteInput, input);
      if (!call) {
        return undefined;
      }
      // The actions only: never their arguments, the model's rationale or
      // the session.
      return {
        tools: call.tools.flatMap((tool) =>
          SLUG.test(tool.tool_slug) ? [{ tool_slug: tool.tool_slug }] : [],
        ),
      };
    },
    output: (output) => multiExecuteOutcome(output),
  },
  // Code and what it printed may hold anything from the owner's apps.
  COMPOSIO_REMOTE_WORKBENCH: {
    input: (input) =>
      parsed(composioRemoteWorkbenchInput, input) ? {} : undefined,
    output: sandboxOutcome,
  },
  COMPOSIO_REMOTE_BASH_TOOL: {
    input: (input) => (parsed(composioRemoteBashInput, input) ? {} : undefined),
    output: sandboxOutcome,
  },
  saveFile: {
    input: (input) => (parsed(saveFileInput, input) ? {} : undefined),
    output: (output) => (parsed(saveFileOutput, output) ? {} : undefined),
  },
  // A memory is about the owner, not the conversation: a viewer learns
  // only that one was saved, updated or removed.
  saveMemory: {
    input: (input) => (parsed(saveMemoryInput, input) ? {} : undefined),
    output: (output) => {
      const saved = parsed(saveMemoryOutput, output);
      return saved ? { replaced: saved.replaced } : undefined;
    },
  },
  deleteMemory: {
    input: (input) => (parsed(deleteMemoryInput, input) ? {} : undefined),
    output: (output) => (parsed(deleteMemoryOutput, output) ? {} : undefined),
  },
  // The owner's own servers may be private down to their names: a viewer
  // learns that a connected tool was used, and whether it worked. What the
  // assistant wrote from the results is the conversation, and is shown.
  findServerTools: {
    input: (input) => (parsed(findServerToolsInput, input) ? {} : undefined),
    output: (output) =>
      parsed(findServerToolsOutput, output) ? {} : undefined,
  },
  callServerTool: {
    input: (input) => (parsed(callServerToolInput, input) ? {} : undefined),
    output: serverOutcome,
  },
  readServerResource: {
    input: (input) => (parsed(readServerResourceInput, input) ? {} : undefined),
    output: serverOutcome,
  },
};

/**
 * A failed call's `errorText` for a viewer: never displayed, and never the
 * stored error (it may name the owner). The AI SDK's `output-error` state
 * requires the field; in the `shared` audience the tool's label says the
 * step failed, in the viewer's language (`tool-part.tsx` drops this).
 */
export const SHARED_TOOL_ERROR_PLACEHOLDER = "tool-error";

type LooseApproval = {
  id?: unknown;
  approved?: unknown;
  reason?: unknown;
};

type Approval = { id: string; approved?: boolean; reason?: string };

/**
 * What each state carries, as the AI SDK defines it: whether the input
 * must be there, which approval (`absent`: requested, not answered yet;
 * `boolean`: answered either way; `optional-true`: none, or approved), and
 * whether there is an output or an error.
 */
type StateRule = {
  needsInput: boolean;
  approval: "none" | "absent" | "boolean" | "optional-true" | false;
  output?: true;
  error?: true;
};

const STATE_RULES: Record<string, StateRule> = {
  // A call cut off while its input streamed: the partial input does not
  // parse, so a viewer sees only that a call began.
  "input-streaming": { needsInput: false, approval: "none" },
  "input-available": { needsInput: true, approval: "none" },
  "approval-requested": { needsInput: true, approval: "absent" },
  "approval-responded": { needsInput: true, approval: "boolean" },
  "output-available": {
    needsInput: true,
    approval: "optional-true",
    output: true,
  },
  "output-error": { needsInput: false, approval: "optional-true", error: true },
  "output-denied": { needsInput: true, approval: false },
};

/**
 * The approval decision a viewer may see (its id, the answer, the user's
 * reason; never the signature), undefined when the state has none, or null
 * when the part does not have the approval its state requires.
 */
function approvalFor(
  value: unknown,
  rule: StateRule["approval"],
): Approval | undefined | null {
  if (rule === "none" || (rule === "optional-true" && value === undefined)) {
    return undefined;
  }
  if (!value || typeof value !== "object") {
    return null;
  }
  const loose = value as LooseApproval;
  if (typeof loose.id !== "string") {
    return null;
  }
  const answer = typeof loose.approved === "boolean" ? loose.approved : null;
  if (rule === "absent") {
    return answer === null ? { id: loose.id } : null;
  }
  const expected = rule === "optional-true" ? true : rule;
  if (answer === null || (expected !== "boolean" && answer !== expected)) {
    return null;
  }
  return {
    id: loose.id,
    approved: answer,
    ...(typeof loose.reason === "string" ? { reason: loose.reason } : {}),
  };
}

function isToolName(name: string): name is ChatToolName {
  return Object.hasOwn(TOOL_PROJECTIONS, name);
}

/**
 * A stored tool part (`tool-<name>`) as a viewer receives it, or null when
 * it must be dropped (see the comment at the top).
 */
export function projectToolPart(part: {
  type: string;
  [key: string]: unknown;
}): SharedChatMessagePart | null {
  const name = part.type.startsWith("tool-")
    ? part.type.slice("tool-".length)
    : "";
  const state = typeof part.state === "string" ? part.state : "";
  const rule = Object.hasOwn(STATE_RULES, state) ? STATE_RULES[state] : null;
  if (!(rule && isToolName(name) && typeof part.toolCallId === "string")) {
    return null;
  }
  // One projection, read through the shape every entry shares.
  const projection = TOOL_PROJECTIONS[name] as ToolProjection<ChatToolName>;
  const input = projection.input(part.input);
  const approval = approvalFor(part.approval, rule.approval);
  if ((rule.needsInput && input === undefined) || approval === null) {
    return null;
  }
  const projected: Record<string, unknown> = {
    type: part.type,
    toolCallId: part.toolCallId,
    state,
    ...(input === undefined ? {} : { input }),
    ...(approval ? { approval } : {}),
  };
  if (rule.output) {
    const output = projection.output(part.output, input);
    if (output === undefined) {
      return null;
    }
    projected.output = output;
  }
  if (rule.error) {
    projected.errorText = SHARED_TOOL_ERROR_PLACEHOLDER;
  }
  return projected as SharedChatMessagePart;
}

/*
 * What the browser and the server both know about a user's MCP server.
 * Client-safe: no secret, and nothing here ever holds one.
 */

export const MCP_SERVER_STATUSES = [
  /** Reached, its lists are known. */
  "ready",
  /** It wants the user to sign in (or to sign in again). */
  "needs-sign-in",
  /** Its sign-in needs a client id the user registers there. */
  "needs-client",
  /** It could not be reached, or did not answer as an MCP server. */
  "failed",
] as const;
export type McpServerStatus = (typeof MCP_SERVER_STATUSES)[number];

/** Why a server is not `ready`: the page words it. */
export const MCP_PROBLEMS = [
  "address-refused",
  "unreachable",
  "timeout",
  "not-mcp",
  "refused",
  "too-large",
  "busy",
  "sign-in-unsupported",
  "sign-in-failed",
] as const;
export type McpProblem = (typeof MCP_PROBLEMS)[number];

export const MCP_AUTH_MODES = [
  /** The user signs in at the server, if it asks. */
  "user",
  /** The client id and secret alone get the token (client credentials). */
  "client",
] as const;
export type McpAuthMode = (typeof MCP_AUTH_MODES)[number];

export const MCP_TRANSPORTS = ["http", "sse"] as const;
export type McpTransport = (typeof MCP_TRANSPORTS)[number];

/** A JSON Schema as the server sent it. */
export type JsonSchema = Record<string, unknown>;

/** A tool as we keep it: cleaned, cut to size, never trusted. */
export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  /** The server's own claims. Shown, never believed. */
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  /**
   * What the user allowed when they allowed the tool: a change of its
   * name, words, schema or claims is another tool, and asks again.
   */
  fingerprint: string;
}

export interface McpResource {
  /** A URI, or a URI template. */
  uri: string;
  template?: true;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface McpPromptArgument {
  name: string;
  description?: string;
  required?: boolean;
}

export interface McpPrompt {
  name: string;
  title?: string;
  description?: string;
  arguments: McpPromptArgument[];
}

/** A server's lists, as last read. */
export interface McpCatalogue {
  tools: McpTool[];
  resources: McpResource[];
  prompts: McpPrompt[];
  /** The server suggests values for prompt arguments. */
  completions: boolean;
  instructions?: string;
}

export const EMPTY_CATALOGUE: McpCatalogue = {
  tools: [],
  resources: [],
  prompts: [],
  completions: false,
};

/** A server in the list on the connections page and in the chat. */
export interface McpServerSummary {
  id: string;
  name: string;
  /** Of its address only this: the rest may hold a key. */
  host: string;
  enabled: boolean;
  status: McpServerStatus;
  problem: McpProblem | null;
  toolCount: number;
}

/** A server a chat names, with the version of the tool it asks about. */
export interface NamedServer extends McpServerSummary {
  fingerprint?: string;
}

/** One server's own page. */
export interface McpServerDetail extends McpServerSummary {
  /** Names only: a saved value never leaves the server. */
  headerNames: string[];
  authMode: McpAuthMode;
  clientId: string | null;
  hasClientSecret: boolean;
  signedIn: boolean;
  tools: {
    name: string;
    title: string | null;
    description: string | null;
    readOnlyHint: boolean;
    /** Runs without asking in the `ask` mode. */
    allowed: boolean;
    /** Which version of it is shown, to allow that one. */
    fingerprint: string;
  }[];
  prompts: McpPrompt[];
  completions: boolean;
}

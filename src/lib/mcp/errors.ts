import type { McpProblem } from "./types";

/*
 * What can go wrong with a user's server. The message is ours, in English,
 * for the model: a server's or an authorization server's own words are
 * never in it, nor any address, header or token.
 */

const MESSAGES: Record<McpProblem, string> = {
  "address-refused":
    "The server's address leads to a private network, so it cannot be used.",
  unreachable: "The server could not be reached.",
  timeout: "The server did not answer in time.",
  "not-mcp": "The address did not answer as an MCP server.",
  refused: "The server refused the request.",
  "too-large": "The server's answer was too large.",
  busy: "The server is getting too many requests. Try again later.",
  "sign-in-unsupported":
    "The server's sign-in does not meet the security this app requires.",
  "sign-in-failed": "Signing in at the server did not work.",
};

export class McpError extends Error {
  readonly problem: McpProblem;
  /**
   * The request certainly did nothing: it never left, or was turned down.
   * False when nobody can know, a gateway's timeout included.
   */
  readonly notRun: boolean;
  constructor(problem: McpProblem, { notRun = false } = {}) {
    super(MESSAGES[problem]);
    this.name = "McpError";
    this.problem = problem;
    this.notRun = notRun;
  }
}

/** The user has to sign in at the server (again) before it answers. */
export class McpSignInError extends Error {
  /** Permissions the server asked for, on top of what the token has. */
  readonly scope: string | null;
  constructor(scope: string | null = null) {
    super("The user has to sign in at the server first.");
    this.name = "McpSignInError";
    this.scope = scope;
  }
}

/** The authorization server registers no clients: the user has to. */
export class McpClientNeededError extends Error {
  constructor() {
    super("The server's sign-in needs a client id registered by the user.");
    this.name = "McpClientNeededError";
  }
}

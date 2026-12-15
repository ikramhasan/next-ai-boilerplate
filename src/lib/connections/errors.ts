/*
 * The typed failures of the connections library. Callers branch on the
 * class (and `reason`, `retryable`, `status`); messages are English for the
 * logs and, through the tool steps, for the model, and never carry the API
 * key. They are never shown to users: the routes answer with codes
 * (`not_found`, `not_connectable`, `unavailable`) and the pages with notices
 * that the components put into words.
 */

/** Connections are off: no Composio key and no mock. */
export class ConnectionsUnavailableError extends Error {
  override name = "ConnectionsUnavailableError";
  constructor(message = "Connections are not configured.") {
    super(message);
  }
}

/**
 * Composio failed or answered something we cannot use. `retryable` is true
 * for network errors, timeouts, 429 and 5xx; `status` is the HTTP status
 * when there was a response.
 */
export class ConnectionsUpstreamError extends Error {
  override name = "ConnectionsUpstreamError";
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly status?: number;
  constructor(
    message: string,
    options: {
      retryable: boolean;
      retryAfterSeconds?: number;
      status?: number;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.retryable = options.retryable;
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
    if (options.status !== undefined) {
      this.status = options.status;
    }
  }
}

/**
 * The toolkit cannot be connected without setup we do not have: no
 * Composio-managed auth (`no-managed-auth`), it needs no connection
 * (`no-auth`), or it is not in our catalogue (`unknown`).
 */
export class ToolkitNotConnectableError extends Error {
  override name = "ToolkitNotConnectableError";
  readonly toolkit: string;
  readonly reason: "no-managed-auth" | "no-auth" | "unknown";
  constructor(
    toolkit: string,
    reason: ToolkitNotConnectableError["reason"],
    message = `The app "${toolkit}" cannot be connected.`,
  ) {
    super(message);
    this.toolkit = toolkit;
    this.reason = reason;
  }
}

/**
 * A meta tool call that Composio did not complete (`failed`, `blocked`,
 * `input_required`). `message` is Composio's, for the model to read.
 */
export class MetaToolError extends Error {
  override name = "MetaToolError";
  readonly resultType: "failed" | "blocked" | "input_required";
  constructor(
    resultType: MetaToolError["resultType"],
    message: string | null | undefined,
  ) {
    super(message?.trim() || `The tool call ${resultType.replace("_", " ")}.`);
    this.resultType = resultType;
  }
}

/** A chat that is not the caller's (or does not exist). */
export class ConnectionNotFoundError extends Error {
  override name = "ConnectionNotFoundError";
  constructor(message = "Not found.") {
    super(message);
  }
}

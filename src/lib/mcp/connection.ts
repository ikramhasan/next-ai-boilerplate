import "server-only";
import {
  Client,
  InsufficientScopeError,
  type JSONRPCMessage,
  type PriorDiscovery,
  ProtocolError,
  SdkError,
  SdkErrorCode,
  SSEClientTransport,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  withDpopFromProvider,
} from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { siteConfig } from "@/config/site";
import type { McpServerRow } from "@/db/schema/mcp";
import { McpClientNeededError, McpError, McpSignInError } from "./errors";
import {
  type ByteBudget,
  createGuardedFetch,
  type McpFetch,
} from "./guarded-fetch";
import { inboundFilter } from "./inbound";
import { MCP_TIMEOUTS } from "./limits";
import { backgroundAuth } from "./oauth";
import { oauthSettings, oauthStore, readHeaders } from "./secrets";
import type { McpTransport } from "./types";

/*
 * One connection to a user's MCP server, for one piece of work. Both
 * generations of the protocol through the official SDK: it asks
 * `server/discover` first (2026-07-28 and later: every request stands on its
 * own) and falls back to the `initialize` handshake (2025-11-25 and
 * earlier), then here to the old HTTP+SSE transport. What a server spoke
 * is remembered and tried first the next time.
 *
 * We declare elicitation (forms and pages) and the tasks extension, and
 * nothing else: no sampling, no roots, no logging (all deprecated), so a
 * server may not ask for them.
 */

export interface ServerConnection {
  client: Client;
  tasks: TasksClientExtension;
  modern: boolean;
  transport: McpTransport;
  /** To store and pass on the next time. */
  protocol: PriorDiscovery;
  /**
   * Called when a response's stream ended and nothing more can arrive on
   * it. The SDK leaves a request without its answer to the deadline.
   */
  onStreamEnd: (listener: () => void) => void;
}

/** Tells when a response's stream is over, which `request()` does not. */
class HttpTransport extends StreamableHTTPClientTransport {
  streamEnded: (() => void) | null = null;

  override send(
    ...[message, options]: Parameters<StreamableHTTPClientTransport["send"]>
  ) {
    return super.send(message, {
      ...options,
      onRequestStreamEnd: () => {
        options?.onRequestStreamEnd?.();
        this.streamEnded?.();
      },
    });
  }
}

/** Every message of the server goes through `inboundFilter` first. */
function filterInbound(wire: HttpTransport | SSEClientTransport) {
  const read = inboundFilter();
  let listener: typeof wire.onmessage;
  Object.defineProperty(wire, "onmessage", {
    configurable: true,
    get: () => listener,
    set: (next: typeof wire.onmessage) => {
      listener = next
        ? (message: JSONRPCMessage) => {
            const passed = read(message) as JSONRPCMessage | null;
            if (passed) {
              next(passed);
            } else {
              wire.close().catch(() => undefined);
            }
          }
        : undefined;
    },
  });
  return wire;
}

/**
 * The SDK opens a stream again as soon as the server wants (`retry: 0`):
 * never sooner than `streamGap` after the last one.
 */
function withStreamGap(send: McpFetch): McpFetch {
  let next = 0;
  return async (input, init) => {
    if ((init?.method ?? "GET") === "GET") {
      const now = Date.now();
      const wait = Math.max(0, next - now);
      next = now + wait + MCP_TIMEOUTS.streamGap;
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        init?.signal?.throwIfAborted();
      }
    }
    return send(input, init);
  };
}

const nobody = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/**
 * The user's headers on requests to their server's own origin only: a
 * document or endpoint elsewhere never sees them. What the protocol or the
 * signed-in token sets wins.
 */
function withServerHeaders(
  send: McpFetch,
  serverUrl: string,
  headers: Readonly<Record<string, string>>,
): McpFetch {
  const { origin } = new URL(serverUrl);
  return (input, init) => {
    if (new URL(input).origin !== origin) {
      return send(input, init);
    }
    const merged = new Headers(headers);
    for (const [name, value] of new Headers(init?.headers)) {
      merged.set(name, value);
    }
    return send(input, { ...init, headers: merged });
  };
}

function newClient() {
  const tasks = new TasksClientExtension();
  const client = new Client(
    { name: siteConfig.name, version: "1.0.0" },
    {
      capabilities: { elicitation: { form: {}, url: {} } },
      extensions: [tasks],
      versionNegotiation: { mode: "auto" },
      // The user answers, maybe minutes later: `calls.ts` drives the rounds.
      inputRequired: { autoFulfill: false },
      // What bounds a list is the refresh's budget and deadline (`store.ts`).
      listMaxPages: 200,
      // Its diagnostics quote servers.
      logger: nobody,
    },
  );
  client.onerror = () => undefined;
  return { client, tasks };
}

interface Bounds {
  signal?: AbortSignal | undefined;
  /** Bytes all of the connection's responses may take together. */
  budget?: ByteBudget | undefined;
}

function transportFor(
  row: McpServerRow,
  kind: McpTransport,
  budget: ByteBudget | undefined,
) {
  const url = new URL(row.url);
  const headers = readHeaders(row);
  const send = withServerHeaders(
    withStreamGap(createGuardedFetch({ budget })),
    row.url,
    headers,
  );
  // A user who sends their own `Authorization` has signed in with it.
  if (sendsOwnAuth(row)) {
    const options = { fetch: send };
    return kind === "sse"
      ? new SSEClientTransport(url, options)
      : new HttpTransport(url, {
          ...options,
          onInsufficientScope: "throw",
        });
  }
  const { provider, dpop } = backgroundAuth(
    oauthSettings(row),
    oauthStore(row.id),
  );
  const options = {
    authProvider: provider,
    fetch: withDpopFromProvider(dpop)(send as typeof fetch),
  };
  return kind === "sse"
    ? new SSEClientTransport(url, options)
    : new HttpTransport(url, {
        ...options,
        onInsufficientScope: "throw",
      });
}

async function open(
  row: McpServerRow,
  kind: McpTransport,
  prior: PriorDiscovery | undefined,
  { signal, budget }: Bounds,
): Promise<ServerConnection> {
  const { client, tasks } = newClient();
  const known = kind === "sse" ? { kind: "legacy" as const } : prior;
  const deadline = AbortSignal.timeout(MCP_TIMEOUTS.setup);
  const wire = filterInbound(transportFor(row, kind, budget));
  try {
    await client.connect(wire, {
      timeout: MCP_TIMEOUTS.setup,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      ...(known ? { prior: known } : {}),
    });
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
  const discover = client.getDiscoverResult();
  const modern = client.getProtocolEra() === "modern";
  return {
    client,
    tasks,
    modern,
    transport: kind,
    onStreamEnd: (listener) => {
      if (wire instanceof HttpTransport) {
        wire.streamEnded = listener;
      }
    },
    protocol:
      modern && discover ? { kind: "modern", discover } : { kind: "legacy" },
  };
}

/** The first of ours, or of the SDK's typed ones, behind an error. */
function chain(error: unknown): unknown[] {
  const found: unknown[] = [];
  let next = error;
  while (next && found.length < 8 && !found.includes(next)) {
    found.push(next);
    next = (next as { cause?: unknown }).cause;
  }
  return found;
}

function statusOf(error: unknown): number | null {
  for (const entry of chain(error)) {
    if (entry instanceof SdkError) {
      const { status, data } = entry as {
        status?: unknown;
        data?: { status?: unknown } | undefined;
      };
      const known = status ?? data?.status;
      if (typeof known === "number") {
        return known;
      }
    }
  }
  return null;
}

const sendsOwnAuth = (row: Pick<McpServerRow, "headerNames">) =>
  row.headerNames.some((name) => name.toLowerCase() === "authorization");

/** The server turned the credentials down: whose turn it is. */
function notLetIn(row: Pick<McpServerRow, "headerNames" | "authMode">): Error {
  if (sendsOwnAuth(row)) {
    return new McpError("refused", { notRun: true });
  }
  return row.authMode === "client"
    ? new McpError("sign-in-failed", { notRun: true })
    : new McpSignInError();
}

function scopeOf(error: unknown): string | null {
  const scope = (error as { requiredScope?: unknown }).requiredScope;
  return typeof scope === "string" ? scope : null;
}

/**
 * A server, or a gateway before it, that broke down or gave up waiting says
 * nothing about how far the request got.
 */
function statusError(status: number): McpError {
  if (status >= 500 || status === 408) {
    return new McpError("unreachable");
  }
  return new McpError(status === 429 ? "busy" : "not-mcp", { notRun: true });
}

const isTimeout = (error: unknown) =>
  (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout) ||
  (error instanceof Error && error.name === "TimeoutError");

/** Any failure of a connection or request as one of our errors. */
export function serverError(
  error: unknown,
  row: Pick<McpServerRow, "headerNames" | "authMode">,
): Error {
  const errors = chain(error);
  const own = errors.find(
    (entry) =>
      entry instanceof McpError ||
      entry instanceof McpSignInError ||
      entry instanceof McpClientNeededError,
  );
  if (own) {
    return own as Error;
  }
  const scoped = errors.find(
    (entry) => entry instanceof InsufficientScopeError,
  );
  if (scoped && !sendsOwnAuth(row) && row.authMode === "user") {
    return new McpSignInError(scopeOf(scoped));
  }
  const status = statusOf(error);
  if (
    status === 401 ||
    errors.some((entry) => entry instanceof UnauthorizedError)
  ) {
    return notLetIn(row);
  }
  if (scoped || status === 403) {
    return new McpError("refused", { notRun: true });
  }
  if (errors.some(isTimeout)) {
    return new McpError("timeout");
  }
  if (status !== null) {
    return statusError(status);
  }
  if (errors.some((entry) => entry instanceof ProtocolError)) {
    return new McpError("not-mcp", { notRun: true });
  }
  // The socket failed (`fetch failed`), or the answer was no JSON-RPC.
  return new McpError(
    errors.some((entry) => entry instanceof TypeError)
      ? "unreachable"
      : "not-mcp",
  );
}

/** A failure that says "not this protocol", not "not now" or "not you". */
function otherProtocol(error: unknown, row: McpServerRow): boolean {
  const mapped = serverError(error, row);
  return (
    mapped instanceof McpError &&
    // Some older servers break down over a request they do not know.
    (mapped.problem === "not-mcp" || statusOf(error) !== null) &&
    mapped.problem !== "refused" &&
    mapped.problem !== "busy"
  );
}

async function connect(
  row: McpServerRow,
  { discover, ...bounds }: Bounds & { discover?: boolean | undefined },
): Promise<ServerConnection> {
  const prior = (row.protocol ?? undefined) as PriorDiscovery | undefined;
  if (row.transport && prior && !discover) {
    try {
      return await open(row, row.transport, prior, bounds);
    } catch (error) {
      if (!otherProtocol(error, row)) {
        throw error;
      }
      // It speaks something else now: find out again.
    }
  }
  try {
    return await open(row, "http", undefined, bounds);
  } catch (error) {
    if (!otherProtocol(error, row)) {
      throw error;
    }
    try {
      return await open(row, "sse", undefined, bounds);
    } catch {
      throw error;
    }
  }
}

/**
 * Connect, work, close. Failures to connect are ours (`serverError`).
 *
 * What a server spoke is trusted from the last time: with a server of the
 * current protocol, connecting sends nothing at all. `discover` asks it
 * again, which only reading its lists does.
 */
export async function withServer<T>(
  row: McpServerRow,
  work: (connection: ServerConnection) => Promise<T>,
  options: Bounds & { discover?: boolean } = {},
): Promise<T> {
  let connection: ServerConnection;
  try {
    connection = await connect(row, options);
  } catch (error) {
    options.signal?.throwIfAborted();
    throw serverError(error, row);
  }
  try {
    return await work(connection);
  } finally {
    await endSession(connection);
  }
}

/** Older servers keep a session until told otherwise. */
async function endSession({ client, modern, transport }: ServerConnection) {
  const wire = client.transport;
  if (
    !modern &&
    transport === "http" &&
    wire instanceof StreamableHTTPClientTransport
  ) {
    await Promise.race([
      wire.terminateSession().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }
  await client.close().catch(() => undefined);
}

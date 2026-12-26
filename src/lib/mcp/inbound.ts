import {
  MAX_MCP_SCHEMA_CHARS,
  MAX_MCP_SCHEMA_DEPTH,
  MAX_MCP_SERVER_NOTIFICATIONS,
  MAX_MCP_SERVER_REQUESTS,
} from "./limits";

/*
 * What a server sends, before the SDK works on it. Pure.
 *
 * - The SDK answers every request of a server with an HTTP request of its
 *   own, so a stream of pings would open a connection each: past a few, the
 *   connection ends.
 * - It walks the schema of every listed tool (for `x-mcp-header`), copying
 *   the path at each property: a deep, wide schema takes more memory than
 *   the process has. A tool whose schema we would not keep is taken out of
 *   the list first (`catalogue.ts` has the same limits).
 */

/** Whether `value` nests deeper than `max`; never goes deeper itself. */
function deeperThan(value: unknown, max: number): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    max === 0 || Object.values(value).some((item) => deeperThan(item, max - 1))
  );
}

/** Small and flat enough to look into. */
function isUsableSchema(schema: unknown): boolean {
  return (
    !deeperThan(schema, MAX_MCP_SCHEMA_DEPTH) &&
    (JSON.stringify(schema) ?? "").length <= MAX_MCP_SCHEMA_CHARS
  );
}

function withUsableTools(message: unknown): unknown {
  const { result } = message as { result?: unknown };
  const tools = (result as { tools?: unknown } | null | undefined)?.tools;
  if (!Array.isArray(tools)) {
    return message;
  }
  return {
    ...(message as object),
    result: {
      ...(result as object),
      tools: tools.filter((tool) =>
        isUsableSchema((tool as { inputSchema?: unknown } | null)?.inputSchema),
      ),
    },
  };
}

/**
 * Reads one connection's messages: what the SDK may see of each, or null
 * once the server has sent more than any real one does.
 */
export function inboundFilter(): (message: unknown) => unknown {
  let requests = 0;
  let notifications = 0;
  return (message) => {
    if (typeof message !== "object" || message === null) {
      return message;
    }
    if (!("method" in message)) {
      return withUsableTools(message);
    }
    if ("id" in message) {
      requests++;
    } else {
      notifications++;
    }
    return requests > MAX_MCP_SERVER_REQUESTS ||
      notifications > MAX_MCP_SERVER_NOTIFICATIONS
      ? null
      : message;
  };
}

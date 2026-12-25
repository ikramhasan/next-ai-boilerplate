import {
  MAX_MCP_HEADER_NAME_CHARS,
  MAX_MCP_HEADER_VALUE_CHARS,
} from "./limits";

/*
 * The headers a user may send with every request to their server: any name,
 * any scheme of `Authorization`, except the ones HTTP or MCP own. Pure and
 * client-safe.
 */

/** RFC 9110 `token`. */
const NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** Visible Latin-1, space and tab: what an HTTP client can send. */
const VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;

/** The connection's, the body's and the protocol's own headers. */
const RESERVED = new Set([
  "accept",
  "accept-encoding",
  "connection",
  "content-encoding",
  "content-length",
  "content-type",
  "dpop",
  "expect",
  "host",
  "http2-settings",
  "keep-alive",
  "last-event-id",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export type HeaderIssue = "name" | "reserved" | "value";

export function headerIssue(name: string, value: string): HeaderIssue | null {
  if (!NAME.test(name) || name.length > MAX_MCP_HEADER_NAME_CHARS) {
    return "name";
  }
  const lower = name.toLowerCase();
  if (RESERVED.has(lower) || lower.startsWith("mcp-")) {
    return "reserved";
  }
  return !value.trim() ||
    value.length > MAX_MCP_HEADER_VALUE_CHARS ||
    !VALUE.test(value)
    ? "value"
    : null;
}

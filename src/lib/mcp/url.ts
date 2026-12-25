import { MAX_MCP_URL_CHARS } from "./limits";

/*
 * The address of an MCP server as a user types it. Pure and client-safe:
 * where the name leads is checked when the server connects
 * (`guarded-fetch.ts`), on every connection.
 */

/** `mcp.example.com/mcp` → `https://mcp.example.com/mcp`; null: no address. */
export function parseServerUrl(value: string): URL | null {
  const text = value.trim();
  if (!text || text.length > MAX_MCP_URL_CHARS || /[\s\\]/.test(text)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    );
  } catch {
    return null;
  }
  if (!(url.protocol === "https:" || url.protocol === "http:")) {
    return null;
  }
  // A password in an address ends up in logs; headers are the place for one.
  if (url.username || url.password || !url.hostname) {
    return null;
  }
  url.hash = "";
  return url;
}

/** `mcp.example.com`: some servers take a key in the path or the query. */
export function displayAddress(url: string): string {
  return URL.canParse(url) ? new URL(url).host : "";
}

const GENERIC_LABELS = new Set(["mcp", "www", "api", "app", "server"]);

/** A first name for a server from its address: "linear" for mcp.linear.app. */
export function nameFromUrl(url: URL): string {
  const labels = url.hostname.split(".");
  if (labels.length < 2 || /^[\d.]+$/.test(url.hostname)) {
    return url.hostname;
  }
  const label =
    labels.slice(0, -1).find((part) => !GENERIC_LABELS.has(part)) ??
    labels[0] ??
    url.hostname;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

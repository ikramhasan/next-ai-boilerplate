/*
 * Connections (third-party apps through Composio): the types shared by the
 * server library, the schema and the UI. Client-safe: no server imports.
 */

/**
 * How a toolkit is connected, decided from Composio's catalogue entry
 * (`authKindOf` in `toolkit-rules.ts`):
 *
 * - `managed`: Composio's own OAuth app; the user just signs in.
 * - `credentials`: Composio's hosted page collects an API key, a password or
 *   registers an OAuth client dynamically; no setup on our side.
 * - `none`: the toolkit needs no connection at all.
 * - `unavailable`: would need an OAuth app of our own (or Composio refused
 *   to mint a link); never listed.
 */
export const TOOLKIT_AUTH_KINDS = [
  "managed",
  "credentials",
  "none",
  "unavailable",
] as const;
export type ToolkitAuthKind = (typeof TOOLKIT_AUTH_KINDS)[number];

/**
 * The backend a stored row came from: real Composio, or the in-process
 * fake (`COMPOSIO_MOCK=true`). Both may run against the same database
 * (tests, e2e, a developer trying the mock), so every row carries its
 * source and each backend reads and writes only its own.
 */
export const CONNECTION_SOURCES = ["composio", "mock"] as const;
export type ConnectionSource = (typeof CONNECTION_SOURCES)[number];

/** `ready`: a toolkit that needs no connection (`authKind: "none"`). */
export type ConnectionStatus = "connected" | "not-connected" | "ready";

/** One row of the `/connections` catalogue as the signed-in user sees it. */
export interface ConnectionToolkit {
  slug: string;
  name: string;
  description: string;
  /** Only ever on `logos.composio.dev`; null means draw initials. */
  logoUrl: string | null;
  authKind: ToolkitAuthKind;
  categories: string[];
  status: ConnectionStatus;
  /** ISO time of the oldest active connection, when connected. */
  connectedAt: string | null;
}

export type ConnectionsFilter = "all" | "connected";

/**
 * Whether a connection tool's write actions need the user's approval
 * (`ask`) or run straight away (`bypass`). Read actions never ask.
 */
export const TOOL_PERMISSION_MODES = ["ask", "bypass"] as const;
export type ToolPermissionMode = (typeof TOOL_PERMISSION_MODES)[number];

/**
 * Composio's meta tools, which the chat exposes under the same names. The
 * model was trained on Composio's descriptions of them, so the names stay.
 */
export const META_TOOL_SLUGS = [
  "COMPOSIO_SEARCH_TOOLS",
  "COMPOSIO_GET_TOOL_SCHEMAS",
  "COMPOSIO_MANAGE_CONNECTIONS",
  "COMPOSIO_MULTI_EXECUTE_TOOL",
  "COMPOSIO_REMOTE_WORKBENCH",
  "COMPOSIO_REMOTE_BASH_TOOL",
] as const;
export type MetaToolSlug = (typeof META_TOOL_SLUGS)[number];

/** The meta tools that run the model's code in Composio's sandbox. */
export type SandboxToolSlug = Extract<
  MetaToolSlug,
  "COMPOSIO_REMOTE_WORKBENCH" | "COMPOSIO_REMOTE_BASH_TOOL"
>;

export function isSandboxTool(slug: MetaToolSlug): slug is SandboxToolSlug {
  return (
    slug === "COMPOSIO_REMOTE_WORKBENCH" || slug === "COMPOSIO_REMOTE_BASH_TOOL"
  );
}

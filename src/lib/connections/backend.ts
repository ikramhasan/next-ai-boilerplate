import "server-only";
import { env } from "@/env";
import { createComposioBackend } from "./composio-backend";
import type {
  CatalogueItem,
  ConnectedAccount,
  ExecuteMetaResponse,
} from "./composio-schemas";
import { connectionsMocked } from "./config";
import { ConnectionsUnavailableError } from "./errors";
import { getMockBackend } from "./mock-backend";
import type { MetaToolSlug } from "./types";

/*
 * The only seam between the app and Composio. Everything in
 * `src/lib/connections/` goes through `getBackend()`, which returns the
 * real client (`composio-backend.ts`) or the in-process fake
 * (`mock-backend.ts`, COMPOSIO_MOCK=true). Every value crossing it has been
 * parsed with zod (`composio-schemas.ts`).
 */

export const ACCOUNT_STATUSES = [
  "INITIALIZING",
  "INITIATED",
  "ACTIVE",
  "FAILED",
  "EXPIRED",
  "INACTIVE",
  "REVOKED",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export interface CreatedSession {
  sessionId: string;
  /** The meta tools the session exposes. */
  tools: string[];
}

export interface CreatedLink {
  /** Composio's hosted connect page (the mock: an app-relative path). */
  redirectUrl: string;
  connectedAccountId: string | null;
}

export interface ToolMetadata {
  slug: string;
  name: string;
  toolkitSlug: string;
  tags: string[];
}

/** An app's action that ran, as Composio bills it. */
export interface AppCall {
  /** Composio's log id: unique, and the same on every read. */
  logId: string;
  toolkit: string;
}

export interface AppCallPage {
  calls: AppCall[];
  /** When the page's last log entry was written, null on an empty page. */
  readThrough: Date | null;
  /** The next page, null after the last. */
  cursor: string | null;
}

export interface ConnectionsBackend {
  /** The whole catalogue, every page, most used first. */
  listCatalogue(): Promise<CatalogueItem[]>;
  createSession(
    userId: string,
    options: { callbackUrl: string },
  ): Promise<CreatedSession>;
  /** Succeeds when the session is already gone. */
  deleteSession(sessionId: string): Promise<void>;
  executeMeta(
    sessionId: string,
    slug: MetaToolSlug,
    args: Record<string, unknown>,
  ): Promise<ExecuteMetaResponse>;
  /** Throws `ToolkitNotConnectableError` when Composio refuses the toolkit. */
  createLink(
    sessionId: string,
    toolkit: string,
    callbackUrl: string,
  ): Promise<CreatedLink>;
  /**
   * Accounts Composio files under `userId`, every page. Composio does not
   * enforce ownership: callers still check `user_id` on each item.
   */
  listAccounts(
    userId: string,
    filter?: {
      toolkits?: readonly string[];
      statuses?: readonly AccountStatus[];
    },
  ): Promise<ConnectedAccount[]>;
  /** Succeeds when the account is already gone. */
  deleteAccount(connectedAccountId: string): Promise<void>;
  /**
   * The bytes behind a sandbox file link (`isSandboxFileUrl`), at most
   * `maxBytes`. Null when the link is gone (they last about a day) or the
   * file is larger.
   */
  downloadSandboxFile(
    url: string,
    maxBytes: number,
  ): Promise<Uint8Array | null>;
  /** Null when Composio does not know the tool. */
  getTool(slug: string): Promise<ToolMetadata | null>;
  /**
   * A page of the billed app calls of a session in a time range, oldest
   * first, those made by code in its sandbox included. Not in it: failed
   * calls and the meta tools, which Composio does not bill.
   */
  listAppCalls(
    sessionId: string,
    range: { from: Date; to: Date; cursor?: string | undefined },
  ): Promise<AppCallPage>;
  /** Tokens of the models Composio ran for the session's sandbox code. */
  sandboxModelTokens(sessionId: string, since: Date): Promise<number>;
}

/*
 * Module scope, never `globalThis`: a dev hot reload re-evaluates this
 * module and the error classes the backend throws together, so `instanceof`
 * in freshly loaded code keeps matching. A cached backend from the old
 * module would throw the old classes.
 */
let cachedComposio: { apiKey: string; backend: ConnectionsBackend } | null =
  null;

/** The backend for this request; throws when connections are off. */
export function getBackend(): ConnectionsBackend {
  if (connectionsMocked()) {
    return getMockBackend();
  }
  const apiKey = env.COMPOSIO_API_KEY;
  if (apiKey === undefined) {
    throw new ConnectionsUnavailableError();
  }
  if (cachedComposio?.apiKey !== apiKey) {
    cachedComposio = { apiKey, backend: createComposioBackend({ apiKey }) };
  }
  return cachedComposio.backend;
}

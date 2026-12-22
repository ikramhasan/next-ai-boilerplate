import { log } from "@/lib/log";
import "server-only";
import { APIError, Auth, Composio } from "@composio/client";
import type { z } from "zod";
import type {
  AccountStatus,
  AppCall,
  AppCallPage,
  ConnectionsBackend,
  CreatedLink,
  CreatedSession,
  ToolMetadata,
} from "./backend";
import {
  type ConnectedAccount,
  cataloguePageSchema,
  composioErrorBodySchema,
  connectedAccountsPageSchema,
  executeMetaResponseSchema,
  executionLogPageSchema,
  executionLogSchema,
  linkCreatedSchema,
  parseCatalogue,
  sessionCreatedSchema,
  toolMetadataSchema,
  usageSummarySchema,
} from "./composio-schemas";
import { ConnectionsUpstreamError, ToolkitNotConnectableError } from "./errors";
import {
  ACCOUNTS_MAX_PAGES,
  ACCOUNTS_PAGE_SIZE,
  CATALOGUE_MAX_PAGES,
  CATALOGUE_PAGE_SIZE,
  COMPOSIO_BASE_URL,
  COMPOSIO_CATALOGUE_TIMEOUT_MS,
  COMPOSIO_DOWNLOAD_TIMEOUT_MS,
  COMPOSIO_EXECUTE_TIMEOUT_MS,
  COMPOSIO_READ_RETRIES,
  COMPOSIO_REQUEST_TIMEOUT_MS,
  COMPOSIO_SANDBOX_TIMEOUT_MS,
  METER_LOG_PAGE_SIZE,
} from "./limits";
import { isSandboxFileUrl, sandboxStorageUrl } from "./sandbox-files";
import { isSandboxTool } from "./types";

/*
 * The real backend, over `@composio/client` (Composio's generated REST
 * client; one HTTP stack, no `@composio/core`).
 *
 * The client is always given the key and the base URL: its constructor
 * reads no environment variable (only the static `fromEnv`, never called
 * here, does) and it sends no telemetry, only its identity headers
 * (`x-client-library`, version, runtime) with each request.
 *
 * Retries: reads retry on 429, 5xx and connection errors; meta tool calls
 * never do, because a multi-execute that timed out may still have sent the
 * email, and doing it twice is worse than reporting the failure.
 */

/**
 * For a read Composio serves as a POST: the client retries only the other
 * methods by itself.
 */
const READ_BY_POST = { maxRetries: COMPOSIO_READ_RETRIES };

export function createComposioBackend({
  apiKey,
  baseUrl = COMPOSIO_BASE_URL,
}: {
  apiKey: string;
  baseUrl?: string;
}): ConnectionsBackend {
  const client = new Composio({
    auth: Auth.project(apiKey),
    baseURL: baseUrl,
    timeout: COMPOSIO_REQUEST_TIMEOUT_MS,
    maxRetries: COMPOSIO_READ_RETRIES,
    logLevel: "warn",
  });

  return {
    async listCatalogue() {
      const raw: unknown[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < CATALOGUE_MAX_PAGES; page++) {
        const body = await call("list toolkits", cataloguePageSchema, () =>
          client.toolkits.list(
            {
              limit: CATALOGUE_PAGE_SIZE,
              sort_by: "usage",
              include_deprecated: false,
              ...(cursor ? { cursor } : {}),
            },
            { timeout: COMPOSIO_CATALOGUE_TIMEOUT_MS },
          ),
        );
        raw.push(...body.items);
        cursor = body.next_cursor ?? undefined;
        if (!cursor || body.items.length === 0) {
          const { items, rejected } = parseCatalogue(raw);
          if (rejected > 0) {
            log.warn(
              `[connections] skipped ${rejected} unreadable catalogue item(s)`,
            );
          }
          return items;
        }
      }
      throw new ConnectionsUpstreamError(
        `The Composio catalogue has more than ${CATALOGUE_MAX_PAGES} pages.`,
        { retryable: false },
      );
    },

    async createSession(userId, { callbackUrl }): Promise<CreatedSession> {
      const body = await call("create session", sessionCreatedSchema, () =>
        client.toolRouter.session.create({
          user_id: userId,
          manage_connections: {
            enable: true,
            callback_url: callbackUrl,
            // The chat never disconnects an app; the catalogue page does.
            enable_connection_removal: false,
          },
          // Code in the sandbox can act through the user's connections
          // (`run_composio_tool`, `proxy_execute`), so both sandbox tools
          // ask for approval (`APPROVAL_TOOLS`).
          workbench: { enable: true },
          instant: false,
        }),
      );
      return { sessionId: body.session_id, tools: body.tool_router_tools };
    },

    async deleteSession(sessionId) {
      await ignoreNotFound(() =>
        call("delete session", null, () =>
          client.toolRouter.session.delete(sessionId),
        ),
      );
    },

    async executeMeta(sessionId, slug, args) {
      const execute = () =>
        call("execute tool", executeMetaResponseSchema, () =>
          client.toolRouter.session.executeMeta(
            sessionId,
            { slug, arguments: args },
            {
              timeout: isSandboxTool(slug)
                ? COMPOSIO_SANDBOX_TIMEOUT_MS
                : COMPOSIO_EXECUTE_TIMEOUT_MS,
              maxRetries: 0,
            },
          ),
        );
      try {
        return await execute();
      } catch (error) {
        // A chat's session from before the sandbox was on refuses the call
        // before running anything: turn it on there, then run it.
        if (!(isSandboxTool(slug) && isWorkbenchOff(error))) {
          throw error;
        }
        await call("update session", null, () =>
          client.toolRouter.session.patch(sessionId, {
            workbench: { enable: true },
          }),
        );
        return execute();
      }
    },

    async createLink(sessionId, toolkit, callbackUrl): Promise<CreatedLink> {
      try {
        const body = await call("create link", linkCreatedSchema, () =>
          client.toolRouter.session.link(sessionId, {
            toolkit,
            callback_url: callbackUrl,
          }),
        );
        return {
          redirectUrl: body.redirect_url,
          connectedAccountId: body.connected_account_id ?? null,
        };
      } catch (error) {
        const slug = errorSlug(error);
        if (slug === "ToolRouterV2_NoManagedAuth") {
          throw new ToolkitNotConnectableError(toolkit, "no-managed-auth");
        }
        if (slug === "ToolRouterV2_ToolkitsIsNoAuth") {
          throw new ToolkitNotConnectableError(toolkit, "no-auth");
        }
        throw error;
      }
    },

    async listAccounts(userId, filter = {}) {
      const accounts: ConnectedAccount[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < ACCOUNTS_MAX_PAGES; page++) {
        const body = await call(
          "list accounts",
          connectedAccountsPageSchema,
          () =>
            client.connectedAccounts.list({
              user_ids: [userId],
              limit: ACCOUNTS_PAGE_SIZE,
              ...(filter.toolkits?.length
                ? { toolkit_slugs: [...filter.toolkits] }
                : {}),
              ...(filter.statuses?.length
                ? { statuses: [...filter.statuses] as AccountStatus[] }
                : {}),
              ...(cursor ? { cursor } : {}),
            }),
        );
        accounts.push(...body.items);
        cursor = body.next_cursor ?? undefined;
        if (!cursor || body.items.length === 0) {
          return accounts;
        }
      }
      // A user with over a thousand accounts: what we have is still right
      // for every check that only looks for a match.
      return accounts;
    },

    async deleteAccount(connectedAccountId) {
      await ignoreNotFound(() =>
        call("delete account", null, () =>
          client.connectedAccounts.delete(connectedAccountId),
        ),
      );
    },

    async downloadSandboxFile(url, maxBytes) {
      if (!isSandboxFileUrl(url)) {
        return null;
      }
      const signal = AbortSignal.timeout(COMPOSIO_DOWNLOAD_TIMEOUT_MS);
      try {
        // Public links: no key is sent. Redirects are followed by hand, once,
        // so a link can never point the server anywhere else.
        const link = await fetch(url, { redirect: "manual", signal });
        await link.body?.cancel();
        assertAnswered(link);
        const target = sandboxStorageUrl(link.headers.get("location"));
        if (!target) {
          return null;
        }
        const file = await fetch(target, { redirect: "error", signal });
        if (!(file.ok && file.body)) {
          await file.body?.cancel();
          assertAnswered(file);
          return null;
        }
        return await readCapped(file.body, maxBytes);
      } catch (error) {
        throw new ConnectionsUpstreamError("The file could not be fetched.", {
          retryable: true,
          cause: error,
        });
      }
    },

    async getTool(slug): Promise<ToolMetadata | null> {
      try {
        const body = await call("get tool", toolMetadataSchema, () =>
          client.tools.retrieve(slug),
        );
        return {
          slug: body.slug,
          name: body.name,
          toolkitSlug: body.toolkit.slug,
          tags: body.tags,
        };
      } catch (error) {
        if (isNotFound(error)) {
          return null;
        }
        throw error;
      }
    },

    async listAppCalls(sessionId, { from, to, cursor }): Promise<AppCallPage> {
      const page = await call("list executions", executionLogPageSchema, () =>
        client.logs.createToolExecution(
          {
            limit: METER_LOG_PAGE_SIZE,
            order_direction: "asc",
            time_range: { from: from.getTime(), to: to.getTime() },
            filters: [
              { field: "session_id", operator: "==", value: sessionId },
            ],
            ...(cursor ? { cursor } : {}),
          },
          READ_BY_POST,
        ),
      );
      const { calls, readThrough } = billedAppCalls(page.logs);
      // The last page is an empty one.
      const more = page.logs.length > 0 && page.next_cursor !== cursor;
      return {
        calls,
        readThrough,
        cursor: more ? (page.next_cursor ?? null) : null,
      };
    },

    async sandboxModelTokens(sessionId, since) {
      const usage = await call("read usage", usageSummarySchema, () =>
        client.project.usage.retrieveSummary(
          {
            from: since.getTime(),
            entity_types: ["sandbox_llm_tokens"],
            filters: { session_id: [sessionId] },
          },
          READ_BY_POST,
        ),
      );
      return Math.round(usage.entities.sandbox_llm_tokens?.total_quantity ?? 0);
    },
  };
}

/**
 * Composio bills executions that succeeded. Its own meta tools (toolkit
 * `composio`) are in the log too, and free.
 */
function billedAppCalls(raw: readonly unknown[]): {
  calls: AppCall[];
  readThrough: Date | null;
} {
  const entries = raw.map((entry) => executionLogSchema.safeParse(entry));
  const unreadable = entries.filter((entry) => !entry.success).length;
  if (unreadable > 0) {
    log.error(
      `[connections] ${unreadable} unreadable execution log entries were not charged`,
    );
  }
  const readable = entries.flatMap((entry) =>
    entry.success ? [entry.data] : [],
  );
  const calls = readable
    .filter(
      (entry) =>
        entry.type === "tool.execution" &&
        entry.succeeded &&
        entry.toolkit !== "composio",
    )
    .map((entry) => ({ logId: entry.id, toolkit: entry.toolkit }));
  return { calls, readThrough: readable.at(-1)?.at ?? null };
}

/** A busy or failing host is worth another try; a 404 is an answer. */
function assertAnswered(response: Response) {
  if (response.status === 429 || response.status >= 500) {
    throw new Error(`HTTP ${response.status}`);
  }
}

/** The whole body, or null as soon as it passes `maxBytes`. */
async function readCapped(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return new Uint8Array(Buffer.concat(chunks, size));
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/**
 * Run one request, turn the client's errors into ours and parse the body.
 * `schema: null` discards the body (deletes).
 */
async function call<T extends z.ZodType>(
  what: string,
  schema: T | null,
  request: () => Promise<unknown>,
): Promise<z.output<T>> {
  let body: unknown;
  try {
    body = await request();
  } catch (error) {
    throw toUpstreamError(what, error);
  }
  if (schema === null) {
    return undefined as z.output<T>;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ConnectionsUpstreamError(
      `Composio answered "${what}" in an unexpected shape.`,
      { retryable: false, cause: parsed.error },
    );
  }
  return parsed.data;
}

function toUpstreamError(what: string, error: unknown) {
  if (!(error instanceof APIError)) {
    return new ConnectionsUpstreamError(`Composio ${what} failed.`, {
      retryable: false,
      cause: error,
    });
  }
  const status = error.status;
  const detail = error.details?.message ?? bodyOf(error)?.error.message;
  const retryable = status === undefined || status === 429 || status >= 500;
  const retryAfter = Number(error.headers?.get("retry-after"));
  return new ConnectionsUpstreamError(
    `Composio ${what} failed${status ? ` (${status})` : ""}${detail ? `: ${detail}` : "."}`,
    {
      retryable,
      ...(status === undefined ? {} : { status }),
      ...(Number.isFinite(retryAfter) && retryAfter >= 0
        ? { retryAfterSeconds: Math.ceil(retryAfter) }
        : {}),
      cause: error,
    },
  );
}

function bodyOf(error: APIError) {
  const parsed = composioErrorBodySchema.safeParse(error.error);
  return parsed.success ? parsed.data : null;
}

function apiErrorOf(error: unknown): APIError | null {
  if (error instanceof ConnectionsUpstreamError) {
    return error.cause instanceof APIError ? error.cause : null;
  }
  return error instanceof APIError ? error : null;
}

function errorSlug(error: unknown): string | null {
  const apiError = apiErrorOf(error);
  if (!apiError) {
    return null;
  }
  return apiError.details?.slug ?? bodyOf(apiError)?.error.slug ?? null;
}

/** 404, or Composio's "X not found" answered with another 4xx. */
function isNotFound(error: unknown): boolean {
  const apiError = apiErrorOf(error);
  if (!apiError || apiError.status === undefined) {
    return false;
  }
  if (apiError.status === 404) {
    return true;
  }
  const message =
    apiError.details?.message ?? bodyOf(apiError)?.error.message ?? "";
  return (
    apiError.status >= 400 &&
    apiError.status < 500 &&
    /\bnot found\b/i.test(message)
  );
}

/** Composio's 400 for a sandbox tool in a session created without one. */
function isWorkbenchOff(error: unknown): boolean {
  const apiError = apiErrorOf(error);
  return (
    apiError?.status === 400 &&
    /workbench is disabled/i.test(
      apiError.details?.message ?? bodyOf(apiError)?.error.message ?? "",
    )
  );
}

async function ignoreNotFound(request: () => Promise<unknown>) {
  try {
    await request();
  } catch (error) {
    if (!isNotFound(error)) {
      throw error;
    }
  }
}

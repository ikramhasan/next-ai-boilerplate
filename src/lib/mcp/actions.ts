"use server";

import type { MessageKey } from "@/i18n/keys";
import { trackFeature } from "@/lib/analytics/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { getCurrentSession } from "@/lib/auth/session";
import { answerRequest } from "./calls";
import { mcpServersEnabled } from "./config";
import { McpClientNeededError, McpError, McpSignInError } from "./errors";
import { completeArgument, getPromptText } from "./prompts";
import {
  allowAllToolsSchema,
  allowNamedToolSchema,
  allowToolSchema,
  answerSchema,
  changeServerSchema,
  completionSchema,
  enableServerSchema,
  newServerSchema,
  promptSchema,
  serverIdSchema,
} from "./requests";
import { startSignIn } from "./sign-in";
import {
  changeServer,
  createServer,
  findServer,
  findServerByName,
  recordServerError,
  refreshServer,
  removeServer,
  type ServerRefusal,
  setAllToolsAllowed,
  setServerEnabled,
  setToolAllowed,
  signOutOfServer,
} from "./store";
import type { McpServerStatus } from "./types";
import { nameFromUrl } from "./url";

/*
 * What a user does with their own servers. Each action re-checks the session
 * and the origin (`runAction`), validates its input, and finds the server
 * among the session user's. No action ever returns a header's value, a
 * secret or a token. The ones that make our server connect somewhere share
 * one limit.
 */

const CONNECTS = { name: "mcp-connect", window: 60, max: 30 } as const;
const EDITS = { name: "mcp-edit", window: 60, max: 60 } as const;

function assertOn() {
  if (!mcpServersEnabled()) {
    throw new ActionError(404, "connections.servers.errors.off");
  }
}

const missing = () =>
  new ActionError(404, "connections.servers.errors.missing");

const REFUSALS: Record<ServerRefusal, MessageKey> = {
  full: "connections.servers.errors.full",
  "name-taken": "connections.servers.errors.nameTaken",
  "not-found": "connections.servers.errors.missing",
};

interface Reached {
  id: string;
  status: McpServerStatus;
}

/** Add a server and reach it. It is added even when it cannot be reached. */
export async function addServerAction(
  input: unknown,
): Promise<ActionResult<Reached>> {
  return runAction(
    newServerSchema,
    input,
    async (server, user) => {
      assertOn();
      const row = await createServer(user.id, {
        ...server,
        name: server.name || nameFromUrl(new URL(server.url)),
        headers: Object.fromEntries(
          server.headers.flatMap(({ name, value }) =>
            value === null ? [] : [[name, value]],
          ),
        ),
      });
      if (typeof row === "string") {
        throw new ActionError(400, REFUSALS[row]);
      }
      trackFeature(user.id, "mcp_server");
      const reached = await refreshServer(row);
      if (!reached) {
        throw missing();
      }
      return { id: row.id, status: reached.status };
    },
    { rateLimit: CONNECTS },
  );
}

export async function changeServerAction(
  input: unknown,
): Promise<ActionResult<Reached>> {
  return runAction(
    changeServerSchema,
    input,
    async ({ id, ...change }, user) => {
      assertOn();
      const row = await changeServer(user.id, id, change);
      if (typeof row === "string") {
        throw new ActionError(400, REFUSALS[row]);
      }
      const reached = await refreshServer(row);
      if (!reached) {
        throw missing();
      }
      return { id, status: reached.status };
    },
    { rateLimit: CONNECTS },
  );
}

/** Reach the server again and read its lists. */
export async function refreshServerAction(
  input: unknown,
): Promise<ActionResult<Reached>> {
  return runAction(
    serverIdSchema,
    input,
    async ({ id }, user) => {
      assertOn();
      const row = await findServer(user.id, id);
      const reached = row ? await refreshServer(row) : null;
      if (!reached) {
        throw missing();
      }
      return { id, status: reached.status };
    },
    { rateLimit: CONNECTS },
  );
}

/** A sign-in that could not start, in our words. */
async function signInFailure(id: string, error: unknown): Promise<never> {
  if (error instanceof McpClientNeededError) {
    await recordServerError(id, error);
    throw new ActionError(400, "connections.servers.errors.clientNeeded");
  }
  if (error instanceof McpError) {
    throw new ActionError(
      400,
      error.problem === "sign-in-unsupported"
        ? "connections.servers.errors.signInUnsupported"
        : "connections.servers.errors.signIn",
    );
  }
  throw error;
}

/** The sign-in page to open. The browser goes there by script. */
export async function signInToServerAction(
  input: unknown,
): Promise<ActionResult<{ url: string }>> {
  return runAction(
    serverIdSchema,
    input,
    async ({ id }, user) => {
      assertOn();
      const current = await getCurrentSession();
      if (!current) {
        throw missing();
      }
      const url = await startSignIn(user.id, current.session.id, id).catch(
        (error: unknown) => signInFailure(id, error),
      );
      if (!url) {
        throw missing();
      }
      return { url: url.href };
    },
    { rateLimit: CONNECTS },
  );
}

export async function signOutOfServerAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    serverIdSchema,
    input,
    async ({ id }, user) => {
      await signOutOfServer(user.id, id);
      const row = await findServer(user.id, id);
      if (row) {
        await refreshServer(row);
      }
      return null;
    },
    { rateLimit: CONNECTS },
  );
}

export async function removeServerAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    serverIdSchema,
    input,
    async ({ id }, user) => {
      await removeServer(user.id, id);
      return null;
    },
    { rateLimit: EDITS },
  );
}

export async function enableServerAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    enableServerSchema,
    input,
    async ({ id, enabled }, user) => {
      if (!(await setServerEnabled(user.id, id, enabled))) {
        throw missing();
      }
      return null;
    },
    { rateLimit: EDITS },
  );
}

/** Let a tool run without asking, or ask again. */
export async function allowToolAction(input: unknown): Promise<ActionResult> {
  return runAction(
    allowToolSchema,
    input,
    async ({ id, tool, ...rule }, user) => {
      if (!(await setToolAllowed(user.id, id, tool, rule))) {
        throw missing();
      }
      return null;
    },
    { rateLimit: EDITS },
  );
}

/** The same for every tool on the server's page. */
export async function allowAllToolsAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    allowAllToolsSchema,
    input,
    async ({ id, ...rule }, user) => {
      const refusal = await setAllToolsAllowed(user.id, id, rule);
      if (refusal === "changed") {
        throw new ActionError(400, "connections.servers.errors.toolsChanged");
      }
      if (refusal) {
        throw missing();
      }
      return null;
    },
    { rateLimit: EDITS },
  );
}

/** The same from a request in the chat, which knows the server's name. */
export async function allowNamedToolAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    allowNamedToolSchema,
    input,
    async ({ server, tool, fingerprint }, user) => {
      const row = await findServerByName(user.id, server);
      const rule = { allowed: true, fingerprint };
      if (!(row && (await setToolAllowed(user.id, row.id, tool, rule)))) {
        throw missing();
      }
      return null;
    },
    { rateLimit: EDITS },
  );
}

/** Answer what a server asks in the middle of a call. */
export async function answerServerAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(
    answerSchema,
    input,
    async (answer, user) => {
      const refusal = await answerRequest(user.id, answer);
      if (refusal) {
        throw new ActionError(
          400,
          refusal === "gone"
            ? "connections.servers.errors.answerGone"
            : "connections.servers.errors.answerInvalid",
        );
      }
      return null;
    },
    { rateLimit: EDITS },
  );
}

function promptFailure(error: unknown): unknown {
  return error instanceof McpError ||
    error instanceof McpSignInError ||
    error instanceof McpClientNeededError ||
    // The server's own refusal (`ProtocolError`), in our words.
    (error as { name?: unknown } | null)?.name === "ProtocolError"
    ? new ActionError(400, "connections.servers.errors.prompt")
    : error;
}

/** A prompt, filled in by the server, for the user's draft. */
export async function getPromptAction(
  input: unknown,
): Promise<ActionResult<{ text: string }>> {
  return runAction(
    promptSchema,
    input,
    async (prompt, user) => {
      assertOn();
      const text = await getPromptText(user.id, prompt).catch(
        (error: unknown) => {
          throw promptFailure(error);
        },
      );
      if (text === null) {
        throw missing();
      }
      return { text };
    },
    { rateLimit: CONNECTS },
  );
}

/** Suggestions while typing an argument: none is fine, an error is not. */
export async function completeArgumentAction(
  input: unknown,
): Promise<ActionResult<{ values: string[] }>> {
  return runAction(
    completionSchema,
    input,
    async (argument, user) => {
      assertOn();
      return {
        values: await completeArgument(user.id, argument).catch(() => []),
      };
    },
    { rateLimit: { name: "mcp-complete", window: 60, max: 120 } },
  );
}

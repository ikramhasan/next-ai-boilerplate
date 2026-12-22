import { Auth, Composio } from "@composio/client";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { env } from "@/env";
import type { ConnectionsBackend } from "@/lib/connections/backend";
import { createComposioBackend } from "@/lib/connections/composio-backend";
import {
  manageConnectionsDataSchema,
  searchToolsDataSchema,
} from "@/lib/connections/composio-schemas";
import { COMPOSIO_BASE_URL } from "@/lib/connections/limits";
import { META_TOOL_SLUGS } from "@/lib/connections/types";

/*
 * Opt-in contract test against the real Composio, the tripwire for the
 * parts of its API we depend on and it does not promise to keep stable
 * (the meta tools' input schemas above all):
 *
 *   COMPOSIO_LIVE=1 pnpm test:integration integration/composio-live.test.ts
 *
 * Needs COMPOSIO_API_KEY (in `.env.local`); skipped otherwise, so the
 * suite never depends on the network. Uses a generic user id and deletes
 * the session and every account it created.
 */
declare global {
  interface ImportMetaEnv {
    /** Set to `1` to run this file against the real Composio. */
    readonly COMPOSIO_LIVE?: string;
  }
}

const live = import.meta.env.COMPOSIO_LIVE === "1";
const USER_ID = "contract-test-user";
const CALLBACK = "http://localhost:3000/connections/callback";

/** The input property paths the chat's tools are written against. */
const RELIED_ON: Record<(typeof META_TOOL_SLUGS)[number], string[][]> = {
  COMPOSIO_SEARCH_TOOLS: [
    ["queries", "items", "properties", "use_case"],
    ["session"],
  ],
  COMPOSIO_GET_TOOL_SCHEMAS: [["tool_slugs"], ["include"], ["session_id"]],
  COMPOSIO_MANAGE_CONNECTIONS: [
    ["toolkits"],
    ["reinitiate_all"],
    ["session_id"],
  ],
  COMPOSIO_MULTI_EXECUTE_TOOL: [
    ["tools", "items", "properties", "tool_slug"],
    ["tools", "items", "properties", "arguments"],
    ["session_id"],
  ],
  COMPOSIO_REMOTE_WORKBENCH: [["code_to_execute"], ["session_id"]],
  COMPOSIO_REMOTE_BASH_TOOL: [["command"], ["session_id"]],
};

const sessionToolsSchema = z.object({
  items: z.array(
    z.object({
      slug: z.string(),
      input_parameters: z.object({
        properties: z.record(z.string(), z.unknown()),
      }),
    }),
  ),
});

function at(schema: unknown, path: string[]): unknown {
  let node: unknown = schema;
  for (const key of path) {
    if (typeof node !== "object" || node === null) {
      return undefined;
    }
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

describe.skipIf(!(live && env.COMPOSIO_API_KEY))("Composio (live)", () => {
  const apiKey = env.COMPOSIO_API_KEY ?? "";
  let backend: ConnectionsBackend;
  let sessionId: string | null = null;

  afterAll(async () => {
    if (!backend) {
      return;
    }
    if (sessionId) {
      await backend.deleteSession(sessionId);
    }
    for (const account of await backend.listAccounts(USER_ID)) {
      if (account.user_id === USER_ID) {
        await backend.deleteAccount(account.id);
      }
    }
    expect(
      (await backend.listAccounts(USER_ID)).filter(
        (account) => account.user_id === USER_ID,
      ),
    ).toEqual([]);
  }, 60_000);

  it("keeps the session, meta tools and their shapes we rely on", async () => {
    backend = createComposioBackend({ apiKey });
    const session = await backend.createSession(USER_ID, {
      callbackUrl: CALLBACK,
    });
    sessionId = session.sessionId;
    expect([...session.tools].sort()).toEqual([...META_TOOL_SLUGS].sort());

    // The session's own copy of the meta tools' input schemas.
    const client = new Composio({
      auth: Auth.project(apiKey),
      baseURL: COMPOSIO_BASE_URL,
    });
    const tools = sessionToolsSchema.parse(
      await client.toolRouter.session.tools(session.sessionId),
    );
    for (const slug of META_TOOL_SLUGS) {
      const tool = tools.items.find((item) => item.slug === slug);
      expect(tool, slug).toBeDefined();
      for (const path of RELIED_ON[slug]) {
        expect(
          at(tool?.input_parameters.properties, path),
          `${slug}: ${path.join(".")}`,
        ).toBeDefined();
      }
    }

    const search = await backend.executeMeta(
      session.sessionId,
      "COMPOSIO_SEARCH_TOOLS",
      {
        queries: [{ use_case: "create a google doc with some text" }],
        session: { generate_id: true },
      },
    );
    expect(search.result_type).toBe("completed");
    const searched = searchToolsDataSchema.parse(search.data);
    expect(searched.results.length).toBeGreaterThan(0);
    expect(
      searched.toolkit_connection_statuses.map((status) => status.toolkit),
    ).toContain("googledocs");

    const manage = await backend.executeMeta(
      session.sessionId,
      "COMPOSIO_MANAGE_CONNECTIONS",
      { toolkits: ["googledocs"] },
    );
    expect(manage.result_type).toBe("completed");
    const managed = manageConnectionsDataSchema.parse(manage.data);
    expect(managed.results.googledocs?.status).toBe("initiated");
    expect(managed.results.googledocs?.redirect_url).toMatch(
      /^https:\/\/connect\.composio\.dev\/link\//,
    );

    // The sandbox: both tools run and answer with what the code printed.
    for (const [slug, args] of [
      ["COMPOSIO_REMOTE_WORKBENCH", { code_to_execute: "print(6 * 7)" }],
      ["COMPOSIO_REMOTE_BASH_TOOL", { command: "echo $((6 * 7))" }],
    ] as const) {
      const ran = await backend.executeMeta(session.sessionId, slug, args);
      expect(ran.result_type, slug).toBe("completed");
      expect(ran.data, slug).toMatchObject({
        stdout: expect.stringContaining("42"),
      });
    }

    // What we charge from: the session's log has the app calls of a batch
    // and of sandbox code, without the failed one and the meta tools; the
    // usage has the sandbox's model tokens. Both arrive within seconds.
    const from = new Date(Date.now() - 60_000);
    const hackerNews = (username?: string) => ({
      tool_slug: "HACKERNEWS_GET_USER",
      arguments: username ? { username } : {},
    });
    await backend.executeMeta(
      session.sessionId,
      "COMPOSIO_MULTI_EXECUTE_TOOL",
      { tools: [hackerNews("pg"), hackerNews("dang"), hackerNews()] },
    );
    await backend.executeMeta(session.sessionId, "COMPOSIO_REMOTE_WORKBENCH", {
      code_to_execute:
        'run_composio_tool("HACKERNEWS_GET_USER", {"username": "pg"})\ninvoke_llm("Say hi")',
    });
    await expect
      .poll(
        async () => {
          const range = { from, to: new Date() };
          const { calls, cursor } = await backend.listAppCalls(
            session.sessionId,
            range,
          );
          // The page after the last one is empty, and ends the log.
          if (cursor) {
            expect(
              await backend.listAppCalls(session.sessionId, {
                ...range,
                cursor,
              }),
            ).toEqual({ calls: [], readThrough: null, cursor: null });
          }
          expect(new Set(calls.map((call) => call.logId)).size).toBe(
            calls.length,
          );
          return calls.map((call) => call.toolkit);
        },
        { timeout: 30_000, interval: 2000 },
      )
      .toEqual(["hackernews", "hackernews", "hackernews"]);
    await expect
      .poll(() => backend.sandboxModelTokens(session.sessionId, from), {
        timeout: 30_000,
        interval: 2000,
      })
      .toBeGreaterThan(0);

    // Tool metadata: a read, a write, and an unknown slug.
    expect((await backend.getTool("GMAIL_FETCH_EMAILS"))?.tags).toContain(
      "readOnlyHint",
    );
    expect((await backend.getTool("GMAIL_SEND_EMAIL"))?.tags).not.toContain(
      "readOnlyHint",
    );
    expect(await backend.getTool("GMAIL_NOT_A_REAL_TOOL_XYZ")).toBeNull();
  }, 120_000);

  it("turns the sandbox on in a session created without it", async () => {
    backend ??= createComposioBackend({ apiKey });
    const client = new Composio({
      auth: Auth.project(apiKey),
      baseURL: COMPOSIO_BASE_URL,
    });
    const old = await client.toolRouter.session.create({
      user_id: USER_ID,
      workbench: { enable: false },
    });
    try {
      const ran = await backend.executeMeta(
        old.session_id,
        "COMPOSIO_REMOTE_BASH_TOOL",
        { command: "echo $((6 * 7))" },
      );
      expect(ran.data).toMatchObject({
        stdout: expect.stringContaining("42"),
      });
    } finally {
      await backend.deleteSession(old.session_id);
    }
  }, 60_000);

  it("reads the whole catalogue", async () => {
    backend ??= createComposioBackend({ apiKey });
    const items = await backend.listCatalogue();
    expect(items.length).toBeGreaterThan(1000);
    expect(items.map((item) => item.slug)).toContain("gmail");
  }, 180_000);
});

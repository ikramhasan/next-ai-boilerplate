import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import {
  acceptedContent,
  completable,
  createMcpHandler,
  inputRequired,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { closeDb } from "@/db/client";
import {
  answerRequest,
  resumeCall,
  startCall,
  waitingCalls,
} from "@/lib/mcp/calls";
import { withServer } from "@/lib/mcp/connection";
import { completeArgument, getPromptText } from "@/lib/mcp/prompts";
import { createServer, refreshServer } from "@/lib/mcp/store";
import { deletePeople, person, toolContext } from "./mcp-harness";

/*
 * Our client against the official SDK's own server, in both generations of
 * the protocol. The scripted server (`e2e/mcp-server.mts`) is written from
 * the specification by the same hand as the client: this one is not.
 */

const official = vi.hoisted(() => ({ origins: [] as string[] }));

vi.mock("@/lib/mcp/config", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/config")>()),
  isTestOrigin: (url: URL) => official.origins.includes(url.origin),
}));

function build(): McpServer {
  const server = new McpServer(
    { name: "official", version: "1.0.0" },
    { instructions: "Weather and bookings." },
  );
  server.registerTool(
    "weather",
    {
      description: "The weather in a city.",
      inputSchema: z.object({ city: z.string() }),
      outputSchema: z.object({ city: z.string(), degrees: z.number() }),
      annotations: { readOnlyHint: true },
    },
    ({ city }) => ({
      content: [{ type: "text", text: `21 degrees in ${city}` }],
      structuredContent: { city, degrees: 21 },
    }),
  );
  server.registerTool(
    "book",
    { description: "Book a table.", inputSchema: z.object({}) },
    (_input, context) => {
      const answered = acceptedContent<{ guests: number }>(
        context.mcpReq.inputResponses,
        "guests",
      );
      return answered
        ? { content: [{ type: "text", text: `For ${answered.guests}` }] }
        : inputRequired({
            inputRequests: {
              guests: inputRequired.elicit({
                message: "How many?",
                requestedSchema: {
                  type: "object",
                  properties: { guests: { type: "integer" } },
                  required: ["guests"],
                },
              }),
            },
          });
    },
  );
  server.registerResource(
    "menu",
    "menu://today",
    { mimeType: "text/plain" },
    (uri) => ({ contents: [{ uri: uri.href, text: "Soup" }] }),
  );
  server.registerPrompt(
    "review",
    {
      description: "Review a place.",
      argsSchema: z.object({
        place: completable(z.string(), (value) =>
          ["bistro", "bakery", "cafe"].filter((name) => name.startsWith(value)),
        ),
      }),
    },
    ({ place }) => ({
      messages: [
        { role: "user", content: { type: "text", text: `Review ${place}.` } },
      ],
    }),
  );
  return server;
}

const http: Server[] = [];

/** Serve a web-standard handler on a port of its own. */
async function serve(handler: (request: Request) => Promise<Response>) {
  const server = createHttpServer((request, response) => {
    const body = ["GET", "HEAD"].includes(request.method ?? "")
      ? undefined
      : (Readable.toWeb(request) as ReadableStream);
    handler(
      new Request(`http://${request.headers.host}${request.url}`, {
        method: request.method ?? "GET",
        headers: request.headers as Record<string, string>,
        ...(body ? { body, duplex: "half" } : {}),
      } as RequestInit),
    )
      .then((answer) => {
        response.writeHead(answer.status, Object.fromEntries(answer.headers));
        if (answer.body) {
          Readable.fromWeb(
            answer.body as Parameters<typeof Readable.fromWeb>[0],
          )
            .on("error", () => response.destroy())
            .pipe(response);
        } else {
          response.end();
        }
      })
      .catch(() => response.destroy());
  });
  http.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  official.origins.push(origin);
  return `${origin}/mcp`;
}

/** One transport per session, as servers of the older protocol keep them. */
function sessions(): (request: Request) => Promise<Response> {
  const open = new Map<string, WebStandardStreamableHTTPServerTransport>();
  return async (request) => {
    const known = open.get(request.headers.get("mcp-session-id") ?? "");
    if (known) {
      return await known.handleRequest(request);
    }
    const transport: WebStandardStreamableHTTPServerTransport =
      new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          open.set(id, transport);
        },
      });
    await build().connect(transport);
    return await transport.handleRequest(request);
  };
}

afterAll(async () => {
  await deletePeople();
  for (const server of http) {
    server.closeAllConnections();
    server.close();
  }
  await closeDb();
});

describe.each([
  {
    kind: "modern",
    handler: () => {
      const { fetch } = createMcpHandler(build);
      return (request: Request) => fetch(request);
    },
  },
  { kind: "legacy", handler: sessions },
] as const)("the official server, $kind", ({ kind, handler }) => {
  it("is found, called, read and completed", async () => {
    const url = await serve(handler());
    const owner = await person();
    const { userId } = owner;
    const created = await createServer(userId, {
      name: kind,
      url,
      headers: { "X-Api-Key": "secret" },
      authMode: "user",
      clientId: null,
      clientSecret: null,
    });
    if (typeof created === "string") {
      throw new Error(created);
    }
    const server = await refreshServer(created);
    if (!server) {
      throw new Error("gone");
    }
    expect(server).toMatchObject({ status: "ready", protocol: { kind } });
    expect(server.catalogue.tools.map((tool) => tool.name)).toEqual([
      "weather",
      "book",
    ]);
    expect(server.catalogue.resources[0]?.uri).toBe("menu://today");

    const result = await withServer(server, ({ client }) =>
      client.callTool({ name: "weather", arguments: { city: "Dhaka" } }),
    );
    expect(result).toMatchObject({
      structuredContent: { city: "Dhaka", degrees: 21 },
    });
    expect(
      await getPromptText(userId, {
        id: server.id,
        prompt: "review",
        arguments: { place: "cafe" },
      }),
    ).toBe("Review cafe.");
    expect(
      await completeArgument(userId, {
        id: server.id,
        prompt: "review",
        argument: "place",
        value: "b",
        arguments: {},
      }),
    ).toEqual(["bistro", "bakery"]);

    // It asks in the middle of a call: by ending the request (modern), or
    // on the open connection, where the step itself waits (legacy).
    const context = await toolContext(owner);
    const call = { server: kind, tool: "book" };
    const started = startCall(context, call, undefined);
    const asked = await vi.waitFor(
      async () => {
        const [waiting] = await waitingCalls(userId, owner.chatId);
        const [first] = waiting?.requests ?? [];
        expect(first).toMatchObject({ kind: "form", message: "How many?" });
        return first;
      },
      { timeout: 5000, interval: 50 },
    );
    expect(
      await answerRequest(userId, {
        toolCallId: context.toolCallId,
        key: asked?.key ?? "",
        action: "accept",
        content: { guests: 4 },
      }),
    ).toBeNull();
    let step = await started;
    if (step.kind === "input") {
      const round = { round: 1, expired: false };
      step = await resumeCall(context, call, round, undefined);
    }
    expect(step).toMatchObject({
      kind: "done",
      output: { outcome: "done", text: "For 4" },
    });
  });
});

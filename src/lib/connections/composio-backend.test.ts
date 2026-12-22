import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createComposioBackend } from "./composio-backend";

/*
 * Reading what to charge, against a stand-in for Composio's API: which log
 * entries count, paging, and that a busy moment is retried (both reads are
 * POSTs, which the client does not retry by itself).
 */

vi.mock("server-only", () => ({}));

const requests: { path: string; body: Record<string, unknown> }[] = [];
let answers: { status: number; body: unknown }[] = [];
let server: Server;
let backend: ReturnType<typeof createComposioBackend>;

beforeAll(async () => {
  server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) {
      text += chunk;
    }
    requests.push({ path: request.url ?? "", body: JSON.parse(text) });
    const answer = answers.shift() ?? { status: 500, body: {} };
    response.writeHead(answer.status, {
      "content-type": "application/json",
      "retry-after-ms": "1",
    });
    response.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  backend = createComposioBackend({
    apiKey: "ak_test",
    baseUrl: `http://127.0.0.1:${port}`,
  });
});

beforeEach(() => {
  requests.length = 0;
  answers = [];
});

afterAll(() => {
  server.close();
});

const entry = (id: string, toolkit: string, status = "success") => ({
  id,
  timestamp: "2026-12-22T18:36:18.426Z",
  type: "tool.execution",
  status,
  level: "info",
  metadata: { toolkit: { slug: toolkit }, tool: { slug: "ANY" } },
  metrics: {},
  parent: null,
});
const range = { from: new Date(1000), to: new Date(2000) };
const busy = { status: 429, body: { error: { message: "busy" } } };

it("lists the billed app calls of one session, page by page", async () => {
  answers = [
    {
      status: 200,
      body: {
        logs: [
          entry("log_1", "gmail"),
          entry("log_2", "gmail", "failed"),
          entry("log_3", "composio"),
        ],
        next_cursor: "next",
      },
    },
    { status: 200, body: { logs: [], next_cursor: null } },
  ];
  expect(await backend.listAppCalls("trs_1", range)).toEqual({
    calls: [{ logId: "log_1", toolkit: "gmail" }],
    readThrough: new Date("2026-12-22T18:36:18.426Z"),
    cursor: "next",
  });
  expect(
    await backend.listAppCalls("trs_1", { ...range, cursor: "next" }),
  ).toEqual({ calls: [], readThrough: null, cursor: null });
  expect(requests[0]?.body).toMatchObject({
    order_direction: "asc",
    time_range: { from: 1000, to: 2000 },
    filters: [{ field: "session_id", operator: "==", value: "trs_1" }],
  });
  expect(requests[1]?.body).toMatchObject({ cursor: "next" });
});

it("tries both reads again when Composio is busy", async () => {
  answers = [
    busy,
    { status: 200, body: { logs: [], next_cursor: null } },
    busy,
    {
      status: 200,
      body: {
        entities: {
          sandbox_llm_tokens: { unit: "tokens", total_quantity: "81" },
        },
      },
    },
  ];
  await backend.listAppCalls("trs_1", range);
  expect(await backend.sandboxModelTokens("trs_1", range.from)).toBe(81);
  expect(requests).toHaveLength(4);
});
